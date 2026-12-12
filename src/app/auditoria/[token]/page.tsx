import { demoAuditFallback } from "@/lib/audits/demoServer";
import { LEAD_AUDIT_TEXT } from "@/lib/audits/leadAudit";
import { auditForToken, loadAuditForTeam } from "@/lib/audits/server";
import { diyOffered } from "@/lib/service/diyLaunchServer";
import { getAdminClient } from "@/lib/supabase/admin";
import { isDemoMode } from "@/lib/supabase/config";
import { getServerSupabase } from "@/lib/supabase/server";
import { requestLocale } from "@/lib/i18n/server";
import DemoAuditLoader from "@/components/audits/DemoAuditLoader";
import LeadAuditDocument, { LeadAuditGone } from "@/components/audits/LeadAuditDocument";

// A Lead Audit (docs/LIVE-FUNNEL.md "The Lead Audit"), printable to PDF.
//
//   /auditoria/<token>   the person's private link (14 days; a new link each
//                        time it is sent, the earlier one stops working). The
//                        server reads it with the service role by the
//                        token's hash. Opened is counted from the browser.
//   /auditoria/<id>      the team's own view (the audit's id): read through
//                        the member's connection, so only who may see the
//                        audit sees it (lead_audits' read policy).
//   /auditoria/demo-…    the demo's audits (DemoAuditLoader).
//
// Never indexed (noindex here and in next.config.mjs, and /auditoria/ is in
// robots' disallow list); link previews get a generic title with no name.
// Credalti DIY shows only while it is offered to the public.

export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function generateMetadata() {
  const { locale } = await requestLocale();
  return { title: LEAD_AUDIT_TEXT[locale].metaTitle, robots: { index: false, follow: false, nocache: true }, openGraph: { title: LEAD_AUDIT_TEXT[locale].metaTitle }, referrer: "no-referrer" as const };
}

export default async function AuditPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const now = new Date();
  const diy = await diyOffered();
  if (isDemoMode()) {
    const fallback = demoAuditFallback(token, now);
    if (!fallback && !token.startsWith("demo-")) return <LeadAuditGone state="gone" locale={(await requestLocale()).locale} />;
    return <DemoAuditLoader id={token} fallback={fallback?.view ?? null} startHref={fallback?.startHref ?? null} diyOffered={diy} />;
  }
  if (UUID.test(token)) {
    const reader = await getServerSupabase();
    const audit = reader ? await loadAuditForTeam(reader, token) : null;
    if (!audit?.snapshot) return <LeadAuditGone state="gone" locale={(await requestLocale()).locale} />;
    return <LeadAuditDocument view={audit.snapshot} diyOffered={diy} startHref={null} token={null} team />;
  }
  const db = getAdminClient();
  const page = db ? await auditForToken(db, token, now) : ({ state: "gone", locale: "en" } as const);
  if (page.state !== "ok") return <LeadAuditGone state={page.state} locale={page.locale} />;
  return <LeadAuditDocument view={page.view} diyOffered={diy} startHref={page.startHref} token={token} team={false} />;
}
