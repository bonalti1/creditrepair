import { NextResponse } from "next/server";
import { agreementReadiness } from "@/lib/agreement/readiness";
import { resolveTerms, withOption, withPlan } from "@/lib/agreement/terms";
import { offerableOption } from "@/lib/service/diyLaunch";
import { diyOffered } from "@/lib/service/diyLaunchServer";
import { loadClientOption } from "@/lib/service/server";
import { offeredSnapshot } from "@/lib/billing/planStore";
import { getAdminClient } from "@/lib/supabase/admin";
import { agreementFromRow } from "@/lib/agreement/record";
import { AGREEMENT_TABLE } from "@/lib/agreement/server";
import { reportError } from "@/lib/observability/errors";
import { getServerSupabase, getSessionUser } from "@/lib/supabase/server";

// The signed-in client's agreement, for the /acuerdo screens. Runs as the
// client through the cookie-bound client, so row-level security applies: a
// client reads their own rows and nothing else (migration 0010).
// In the demo (no database) it answers "not signed in", like the other stores'
// endpoints, and the screens fall back to this device's storage.

export async function GET(req?: Request) {
  const copy = req && new URL(req.url).searchParams.get("copy") === "1";
  const supabase = await getServerSupabase();
  const user = await getSessionUser();
  if (!supabase || !user) return NextResponse.json({ authenticated: false, agreement: null });

  const [{ data: row, error }, { data: profile }] = await Promise.all([
    supabase
      .from(AGREEMENT_TABLE)
      .select("*")
      .eq("user_id", user.id)
      // During an option switch a newer acknowledgement can coexist with a signed contract.
      .order(copy ? "signed_at" : "created_at", { ascending: false, nullsFirst: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("profiles").select("full_name, state").eq("id", user.id).maybeSingle(),
  ]);
  if (error) {
    await reportError(new Error(error.message), { where: "api/agreement", userId: user.id });
    return NextResponse.json({ error: "Could not load the agreement" }, { status: 500 });
  }

  // The plan the client would sign (read with the service role: the catalogue is not the client's to read).
  const admin = getAdminClient();
  // The option the client chose (or signed): the agreement shown is that option's (migration 0042).
  const choice = admin ? await loadClientOption(admin, user.id).catch(() => null) : null;
  // A DIY choice is a new offer: only while Credalti DIY is offered to the public; a client who signed DIY keeps it.
  const option = choice ? offerableOption(choice.chosen ?? choice.option, await diyOffered(), choice.signed) : "full_service";
  const plan = admin ? await offeredSnapshot(admin, user.id, option).catch(() => null) : null;
  const state = typeof profile?.state === "string" ? (profile.state as string) : null;
  const readiness = agreementReadiness({ terms: withOption(withPlan(resolveTerms(), plan), option), state });
  return NextResponse.json({
    plan,
    option,
    switchPending: choice?.switchPending ?? false,
    signedOption: choice?.signed ?? null,
    authenticated: true,
    agreement: row ? agreementFromRow(row as Record<string, unknown>, copy) : null,
    profileName: (profile?.full_name as string | undefined) || null,
    readiness: { mode: readiness.mode, canSign: readiness.canSign, version: readiness.version, stateDocuments: readiness.stateDocuments },
  });
}
