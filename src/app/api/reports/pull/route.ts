import { NextResponse } from "next/server";
import { z } from "zod";
import { getMonitoringAdapter } from "@/lib/monitoring";
import { fetchClientReport } from "@/lib/monitoring/refresh";
import { importReportForUser, ReportImportError } from "@/lib/domain/importReport";
import { getAdminClient } from "@/lib/supabase/admin";
import { resolveActingUser } from "@/lib/supabase/server";

// Adapter-driven pull: fetch the user's current tri-merge report from the
// monitoring partner and run it through the shared import pipeline. Also
// refreshes the stored subscription status (the attack-builder gate).

const bodySchema = z.object({ userId: z.string().uuid().optional() });

export async function POST(req: Request) {
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const acting = await resolveActingUser(req, parsed.data.userId);
  if (!acting) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const db = getAdminClient();
  if (!db) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });

  const adapter = getMonitoringAdapter();

  if (!adapter) {
    return NextResponse.json({ error: "manual_review_required", action: "staff_upload" }, { status: 503 });
  }
  try {
    const { raw, expected, status } = await fetchClientReport(db, acting.userId, adapter);
    const result = await importReportForUser(db, acting.userId, raw, expected);
    return NextResponse.json({ provider: adapter.key, subscriptionStatus: status, ...result });
  } catch (error) {
    const blocked = error instanceof ReportImportError;
    return NextResponse.json(
      { error: blocked ? error.message : "report_refresh_failed", action: "staff_review" },
      { status: blocked ? 409 : 502 },
    );
  }
}
