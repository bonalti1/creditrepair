import { NextResponse } from "next/server";
import { z } from "zod";
import { isStateCode, stateStatus } from "@/lib/compliance/states";
import { readJsonBody } from "@/lib/security/body";
import { rateLimit } from "@/lib/security/rateLimit";
import { getAdminClient } from "@/lib/supabase/admin";

// Waitlist for non-Texas visitors. v1 is Texas-only (spec §8): out-of-state
// marketing pulls in other states' CSO laws, so expansion is a legal project.
// We capture demand instead of serving it.

const bodySchema = z.object({
  email: z.string().trim().max(254).email(),
  state: z.string().trim().toUpperCase().refine((s) => isStateCode(s) && stateStatus(s) === "waitlist"),
  locale: z.enum(["es", "en"]).default("en"),
});

export async function POST(req: Request) {
  // Public, unauthenticated form: cap submissions per caller.
  const limited = rateLimit(req, "waitlist", { limit: 5, windowMs: 10 * 60_000 });
  if (limited) return limited;

  const body = await readJsonBody(req, 4_000);
  if (!body.ok) return NextResponse.json({ error: "Invalid request body" }, { status: body.status });
  const parsed = bodySchema.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const db = getAdminClient();
  if (!db) return NextResponse.json({ ok: false, stored: false }, { status: 503 });

  const { error } = await db.from("waitlist").insert(parsed.data);
  if (error) return NextResponse.json({ ok: false, stored: false }, { status: 500 });
  return NextResponse.json({ ok: true, stored: true });
}
