import { NextResponse } from "next/server";
import { z } from "zod";
import { ALL_STATES, stateStatus } from "@/lib/compliance/states";
import { loadOpenStates } from "@/lib/compliance/stateOpenings";
import { GOALS } from "@/lib/sales/invite";
import { reportError } from "@/lib/observability/errors";
import { readJsonBody } from "@/lib/security/body";
import { rateLimit } from "@/lib/security/rateLimit";
import { convertProspect } from "@/lib/staff/server";
import { creditPartner, referralCodeFromCookie } from "@/lib/partners/attribution";
import { getAdminClient } from "@/lib/supabase/admin";
import { getServerSupabase, getSessionUser } from "@/lib/supabase/server";

// Saves what onboarding established (goal, state, guided or not, who referred
// them) onto the signed-in customer's profile. Runs as the customer, under
// row-level security. Attribution is first-touch: once referred_by is set, a
// later link does not change it.

const bodySchema = z.object({
  goal: z.enum(GOALS.map((g) => g.key) as [string, ...string[]]).optional(),
  state: z.enum(ALL_STATES as unknown as [string, ...string[]]).optional(),
  assisted: z.boolean().optional(),
  referredBy: z.string().regex(/^[a-z0-9-]{2,30}$/).optional(),
  partnerCode: z.string().regex(/^[a-z0-9-]{3,30}$/).optional(),
  // "Do you have a Social Security number or an ITIN?": the kind only, never the number (migration 0030).
  idType: z.enum(["ssn", "itin"]).optional(),
});

export async function POST(req: Request) {
  const limited = rateLimit(req, "profile-onboarding", { limit: 20, windowMs: 60_000 });
  if (limited) return limited;

  const supabase = await getServerSupabase();
  const user = await getSessionUser();
  if (!supabase || !user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });

  const body = await readJsonBody(req, 2_000);
  if (!body.ok) return NextResponse.json({ error: "Invalid request body" }, { status: body.status });
  const parsed = bodySchema.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: z.flattenError(parsed.error) }, { status: 400 });
  const { goal, state, assisted, referredBy } = parsed.data;

  // A state we have not opened (/equipo/estados, migration 0030) is not signed up: the screen offers the
  // waitlist instead (compliance/states.ts). Checked here too, whatever the screen showed.
  if (state) {
    const status = stateStatus(state, await loadOpenStates(getAdminClient()));
    if (status !== "open") return NextResponse.json({ error: "We are not taking clients in this state yet.", code: status === "blocked" ? "state_blocked" : "state_not_open" }, { status: 409 });
  }

  const db = getAdminClient();
  if (!db) return NextResponse.json({ error: "Enrollment temporarily unavailable." }, { status: 503 });
  const { data: existing, error: profileError } = await supabase.from("profiles").select("onboarded_at").eq("id", user.id).maybeSingle();
  if (profileError) return NextResponse.json({ error: "Could not load your profile." }, { status: 503 });
  const update: Record<string, unknown> = { id: user.id };
  if (!existing?.onboarded_at) update.onboarded_at = new Date().toISOString();
  if (goal) update.goal = goal;
  if (state) update.state = state;
  if (assisted !== undefined) update.assisted = assisted;
  if (parsed.data.idType) update.id_type = parsed.data.idType;

  const { error } = await supabase.from("profiles").upsert(update, { onConflict: "id" });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  try {
    // A verified match takes priority over an invitation on this device.
    const phone = user.phone ? `+${user.phone.replace(/^\+/, "")}` : null;
    await convertProspect(db, user.id, phone);
    if (referredBy) {
      const rep = await db.from("staff_members").select("handle").eq("handle", referredBy).eq("active", true).in("role", ["admin", "sales"]).maybeSingle();
      if (rep.error) throw new Error("Could not check the invitation");
      if (rep.data) {
        const saved = await db.from("profiles").update({ referred_by: referredBy }).eq("id", user.id).is("referred_by", null);
        if (saved.error) throw new Error("Could not record the invitation");
      }
    }
    const code = parsed.data.partnerCode ?? referralCodeFromCookie(req.headers.get("cookie"));
    if (code) await creditPartner(db, user.id, code);
    const profile = await db.from("profiles").select("referred_by, referred_partner_id").eq("id", user.id).single();
    if (profile.error) throw new Error("Could not verify attribution");
    if (profile.data.referred_partner_id) {
      const linked = await db.from("leads").update({ partner_id: profile.data.referred_partner_id }).eq("client_user_id", user.id).is("partner_id", null);
      if (linked.error) throw new Error("Could not link the referral");
    }
    return NextResponse.json({ ok: true, referredBy: profile.data.referred_by ?? null });
  } catch (error) {
    await reportError(error, { where: "api/profile/onboarding", userId: user.id });
    // Do not let a partial failure mark the browser's onboarding sync complete.
    return NextResponse.json({ error: "We couldn't finish connecting your account. Please try again." }, { status: 503 });
  }
}
