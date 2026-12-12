"use client";

import { useEffect, useState } from "react";
import { demoAudit, recordDemoAuditEvent } from "@/lib/audits/demoStore";
import type { LeadAuditView } from "@/lib/audits/leadAudit";
import LeadAuditDocument, { LeadAuditGone } from "@/components/audits/LeadAuditDocument";

// DEMO: a demo audit link (/auditoria/demo-…). The audit as a teammate
// generated it in this browser (audits/demoStore.ts), else the same audit
// drawn again on the server from the invented data the id names. Opening it
// with ?equipo=1 is the team's view; without it, "opened" is recorded in this
// browser, so the demo's timeline shows it. Nothing is sent anywhere.

export default function DemoAuditLoader({ id, fallback, startHref, diyOffered }: { id: string; fallback: LeadAuditView | null; startHref: string | null; diyOffered: boolean }) {
  const [view, setView] = useState<LeadAuditView | null>(fallback);
  const [team, setTeam] = useState(true);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const kept = demoAudit(id)?.snapshot ?? null;
    if (kept) setView(kept);
    setTeam(new URLSearchParams(window.location.search).get("equipo") === "1");
    setReady(true);
  }, [id]);

  if (!view) return <LeadAuditGone state="gone" locale="en" />;
  if (!ready) return <LeadAuditDocument view={view} diyOffered={diyOffered} startHref={null} token={null} team />;
  // The team's view has no «Get started» (as with a database); the person's link does.
  return <LeadAuditDocument view={view} diyOffered={diyOffered} startHref={view.kind === "lead" && !team ? startHref : null} token={null} team={team} onOpened={() => recordDemoAuditEvent(id, "opened", null, new Date())} />;
}
