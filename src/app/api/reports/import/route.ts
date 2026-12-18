import { NextResponse } from "next/server";
import { z } from "zod";
import { parseReport } from "@/lib/domain/parser";
import { getAdminClient } from "@/lib/supabase/admin";
import { resolveActingUser } from "@/lib/supabase/server";

// Preview only. A supplied JSON body has no verified partner provenance.
// Persistent uploads go through the reviewed staff import and its case permissions.

const bodySchema = z.object({
  userId: z.string().uuid().optional(),
  report: z.unknown(),
});

export async function POST(req: Request) {
  const parsedBody = bodySchema.safeParse(await req.json().catch(() => null));
  if (!parsedBody.success) {
    return NextResponse.json({ error: parsedBody.error.flatten() }, { status: 400 });
  }

  const acting = await resolveActingUser(req, parsedBody.data.userId);
  if (!acting) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  if (getAdminClient()) {
    return NextResponse.json({ persisted: false, error: "staff_review_required" }, { status: 403 });
  }
  try {
    return NextResponse.json({ persisted: false, items: parseReport(parsedBody.data.report).items });
  } catch {
    return NextResponse.json({ error: "invalid_report" }, { status: 422 });
  }
}
