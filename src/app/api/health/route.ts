import { stageWebhookUrl } from "@/lib/highlevel/stages";
import { NextResponse } from "next/server";
import { BRAND } from "@/lib/brand";
import { agreementReadiness } from "@/lib/agreement/readiness";
import { billingReadiness } from "@/lib/billing/readiness";
import { MONITORING_OFFER } from "@/lib/monitoring/offer";
import { loadLaunchFacts } from "@/lib/launch/server";
import { launchReport } from "@/lib/launch/status";
import { hasSharedSecret } from "@/lib/security/signatures";
import { getAdminClient } from "@/lib/supabase/admin";

// Go-live check. Publicly it only says the app is up. With the shared secret
// (header x-webhook-secret) it reports which integrations are configured and
// whether the database has every table the app needs. It never returns a key,
// only "set" or "missing".

const set = (name: string) => Boolean(process.env[name]?.trim());

const TABLES = [
  "profiles", "monitoring_subscriptions", "report_pulls", "report_items", "item_flags",
  "attack_rounds", "letters", "letter_items", "aba_acknowledgments", "events", "waitlist", "identity_documents", "chat_messages",
  "service_agreements",
  "payment_methods", "payment_method_vault", "charges", "refunds", "billing_pauses",
  "mail_events", "furnishers", "furnisher_changes",
  // The team (0007, 0012) and the console's own records (0014).
  "staff_members", "staff_invitations", "client_assignments", "team_settings", "prospects", "team_audit",
  "staff_notes", "exception_marks", "report_samples",
  // Letter versions and the attorney's approvals (0019).
  "letter_template_versions",
];

export async function GET(req: Request) {
  if (!hasSharedSecret(req, process.env.N8N_WEBHOOK_SECRET)) {
    return NextResponse.json({ ok: true });
  }

  const checks: Array<{ name: string; ok: boolean; needed: "required" | "recommended" | "later"; detail: string }> = [];
  const add = (name: string, ok: boolean, needed: "required" | "recommended" | "later", detail: string) =>
    checks.push({ name, ok, needed, detail });

  const supabaseEnv = set("NEXT_PUBLIC_SUPABASE_URL") && set("NEXT_PUBLIC_SUPABASE_ANON_KEY") && set("SUPABASE_SERVICE_ROLE_KEY");
  // "Base de datos": with these three set the app runs on the database; without the first two it is the demo (src/lib/supabase/config.ts).
  add("Database and login (Supabase)", supabaseEnv, "required", supabaseEnv ? "Keys are set: the app runs on the database." : "Set the three Supabase variables (docs/DATABASE.md). Until then the app is the demo.");

  // Use the same readiness decisions as /equipo/lanzamiento. Only checklist
  // keys and aggregate diagnostics may leave this endpoint, never staff notes.
  const db = supabaseEnv ? getAdminClient() : null;
  const facts = await loadLaunchFacts(db, new Date());
  const report = launchReport(facts);
  const outstanding = report.items.filter((item) => item.needed === "required" && item.state !== "ready").map((item) => item.key);
  add("Launch checklist", report.summary.live, "required", report.summary.live
    ? "All required checks recorded."
    : `Review the following items in /equipo/lanzamiento — ${outstanding.join(", ")}.`);

  if (db) {
    const missing = [...(facts.db?.missingMigrations ?? [])];
    for (const table of TABLES) {
      const { error } = await db.from(table).select("*", { head: true }).limit(1);
      if (error) missing.push(table);
    }
    const { error: columnError } = await db.from("profiles").select("referred_by, state, assisted").limit(1);
    if (columnError) missing.push("profiles columns from migration 0005");
    const { error: roundColumns } = await db.from("attack_rounds").select("sent_by_name, mail_via, responded_at, results").limit(1);
    if (roundColumns) missing.push("attack_rounds columns from migration 0014");
    const { error: pullColumns } = await db.from("report_pulls").select("imported_by_name, reader_key, import_summary").limit(1);
    if (pullColumns) missing.push("report_pulls columns from migration 0014");
    add(
      "Database tables",
      missing.length === 0,
      "required",
      missing.length === 0 ? "All tables present." : `Missing: ${missing.join(", ")}. Apply the migrations in supabase/migrations in order.`,
    );
    const admins = facts.db?.admins ?? 0;
    add("Database: first administrator", admins > 0, "required",
      admins > 0 ? `${admins} active administrator(s).` : "Confirm the first administrator in docs/DATABASE.md.");
    const privateBucket = facts.db?.bucketPrivate === true;
    add("ID photo storage", privateBucket, "required", privateBucket ? "Private bucket present." : "Verify that identity-docs exists and is private.");
    const approved = facts.db?.lettersUnapproved === 0 && !facts.env.lettersAllowUnapproved;
    add("Letters approved by the attorney", approved, "required", approved
      ? "All round templates have an approved version."
      : "Review approvals in /equipo/cartas and remove LETTERS_ALLOW_UNAPPROVED.");
  }

  add(`${BRAND.assistant} (Anthropic)`, set("ANTHROPIC_API_KEY"), "required", set("ANTHROPIC_API_KEY") ? "Key is set." : `Without it ${BRAND.assistant} answers with a fixed fallback and letters are not reworded.`);
  add("Mail (Lob)", facts.env.lobLiveConfigured, "required", facts.env.lobLiveConfigured
    ? "Live key and webhook secret configured. Verify delivery through the controlled mail test."
    : "Live sending requires a live LOB_API_KEY and LOB_WEBHOOK_SECRET.");
  add(
    "Mail tracking (Lob webhook)",
    set("LOB_WEBHOOK_SECRET"),
    "required",
    set("LOB_WEBHOOK_SECRET")
      ? "Secret is set: /api/webhooks/lob accepts signed deliveries."
      : "LOB_WEBHOOK_SECRET is not set: /api/webhooks/lob refuses every delivery, so no letter shows as delivered or returned.",
  );
  const whatsapp = set("WHATSAPP_ACCESS_TOKEN") && set("WHATSAPP_PHONE_NUMBER_ID");
  add("WhatsApp sending", whatsapp, "required", whatsapp ? "Keys are set." : "Without it no WhatsApp message is sent.");
  add(
    "WhatsApp inbound security",
    !whatsapp || (set("WHATSAPP_APP_SECRET") && set("WHATSAPP_WEBHOOK_VERIFY_TOKEN")),
    "required",
    "WHATSAPP_APP_SECRET and WHATSAPP_WEBHOOK_VERIFY_TOKEN must both be set once WhatsApp is live.",
  );
  // Piloto automático (docs/AUTOPILOT.md): recommended, since without it the team reminds clients by hand as before.
  const templates = (process.env.WHATSAPP_APPROVED_TEMPLATES ?? "").split(",").filter((t) => t.trim()).length;
  add(
    "Automatic messages: WhatsApp templates",
    templates > 0,
    "recommended",
    templates > 0
      ? `${templates} approved template(s) listed. Outside the 24-hour window only these go on WhatsApp.`
      : "WHATSAPP_APPROVED_TEMPLATES is empty: outside the 24-hour window no automatic WhatsApp message goes (docs/AUTOPILOT.md lists the templates to approve in Meta).",
  );
  const email = set("EMAIL_API_KEY") && set("EMAIL_FROM") && set("UNSUBSCRIBE_SECRET") && set("NEXT_PUBLIC_COMPANY_ADDRESS") && set("NEXT_PUBLIC_APP_URL");
  add("Automatic messages: email", email, "recommended", email ? "Email is configured, with the unsubscribe link and the postal address." : "EMAIL_API_KEY, EMAIL_FROM, UNSUBSCRIBE_SECRET, NEXT_PUBLIC_COMPANY_ADDRESS and NEXT_PUBLIC_APP_URL are all needed for automatic email.");
  add("App address", facts.env.publicAddressesValid, "required", "Check the app and site HTTPS addresses used in customer links.");
  add("Sales number on the ad page", set("NEXT_PUBLIC_WHATSAPP_NUMBER"), "required", "NEXT_PUBLIC_WHATSAPP_NUMBER sends the ad page's button to WhatsApp.");
  add("Monitoring signup link", Boolean(MONITORING_OFFER.signupUrl), "required", MONITORING_OFFER.signupUrl ? `Set. Price shown: ${MONITORING_OFFER.priceLabel}.` : "NEXT_PUBLIC_MONITORING_SIGNUP_URL is not set; customers cannot subscribe from the app.");
  const mode = facts.env.reportMode;
  add("Report source", mode !== "unavailable", "required",
    mode === "manual" ? "Staff review and upload reports. Automatic pulls are off."
      : mode === "live" ? "A live report adapter is configured."
      : "Use MONITORING_PROVIDER=manual until a verified report adapter is implemented and configured.");
  // No client can sign, so no work can start, until the agreement is ready (docs/AGREEMENT.md).
  const agreement = agreementReadiness();
  add(
    "Service agreement",
    agreement.ready,
    "required",
    agreement.ready
      ? `Version ${agreement.version} is approved and complete.`
      : [
          agreement.missing.length > 0 ? `Not set: ${agreement.missing.map((m) => m.env).join(", ")}.` : "",
          agreement.unverifiedStatutes.length > 0
            ? `Statutory text not yet compared with the official source: ${agreement.unverifiedStatutes.join("; ")}.`
            : "",
          agreement.approved
            ? ""
            : `NEXT_PUBLIC_AGREEMENT_APPROVED_VERSION is not ${agreement.version}: set it once an attorney approves that version.`,
        ]
          .filter(Boolean)
          .join(" "),
  );
  // Nothing is charged until a processor that accepts this business is set up (docs/BILLING.md).
  const billing = billingReadiness();
  add(
    "Billing (payment processor)",
    billing.ready,
    "required",
    billing.ready
      ? `Processor "${billing.gatewayName}" is configured; authorization ${billing.authorizationVersion} is approved. /api/cron/billing must be called hourly.`
      : billing.problems.join(" "),
  );
  add("Team alerts", set("TEAM_WEBHOOK_URL") || set("SALES_WEBHOOK_URL"), "recommended", "TEAM_WEBHOOK_URL tells the team when a client cancels or asks to end the service.");
  add("Error alerts", set("ERROR_WEBHOOK_URL"), "recommended", "ERROR_WEBHOOK_URL sends failures to Slack or n8n.");
  add("New-lead alerts", set("SALES_WEBHOOK_URL"), "recommended", "SALES_WEBHOOK_URL pings sales when a lead writes in.");
  add("Live comment intake", set("LIVE_FUNNEL_WEBHOOK_SECRET"), "recommended", "Check a signed handoff from the comment workflow before broadcasting.");
  add("Webinar video", set("DAILY_API_KEY"), "recommended", "Rehearse in a private class with a host and a second device. A configured key alone does not confirm a connection.");
  add("HighLevel leads", set("HIGHLEVEL_WEBHOOK_SECRET"), "recommended", "HIGHLEVEL_WEBHOOK_SECRET lets HighLevel workflows hand leads to /api/webhooks/highlevel (docs/HIGHLEVEL.md).");
  add("HighLevel WhatsApp (class reminders)", set("HIGHLEVEL_WHATSAPP_WEBHOOK_URL"), "recommended", "HIGHLEVEL_WHATSAPP_WEBHOOK_URL hands each class reminder to the HighLevel workflow that sends it on WhatsApp (docs/HIGHLEVEL.md §6).");
  add("Live class video (Daily)", set("DAILY_API_KEY"), "recommended", "DAILY_API_KEY gives each class in Credalti's room its private video room, passes and recording (docs/WEBINAR-STEP3.md).");
  add("HighLevel stages", Boolean(stageWebhookUrl()), "recommended", "HIGHLEVEL_INBOUND_WEBHOOK_URL receives stage changes from /api/cron/highlevel.");

  const blocking = checks.filter((c) => !c.ok && c.needed === "required").map((c) => c.name);
  return NextResponse.json({ ok: true, readyForCustomers: blocking.length === 0, blocking, checks }, { headers: { "cache-control": "no-store" } });
}
