"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { getLeadData, type LeadList } from "@/lib/leads/data";
import { priorityLeads } from "@/lib/leads/followUp";
import { countByStage, filterLeads, LEAD_FILTERS_ORDER, sortLeads, needsHumanReply, type LeadFilter } from "@/lib/leads/inbox";
import { deniedReason } from "@/lib/staff/permissions";
import { useTx } from "@/lib/staff/i18n/StaffLocale";
import { useStaff } from "@/lib/staff/useStaff";
import Icon from "@/components/Icon";
import LeadAutopilotPanel from "@/components/staff/control/LeadAutopilotPanel";
import LeadConversation from "@/components/staff/control/LeadConversation";
import { FilterBar, LeadRow } from "@/components/staff/control/LeadList";
import LeadNumbers, { QualityStrip } from "@/components/staff/control/LeadNumbers";
import LeadPipeline from "@/components/staff/control/LeadPipeline";
import SafeBoundary from "@/components/staff/control/SafeBoundary";
import { EmptyState, NoAccess, pillTab } from "@/components/staff/ui";

// Credalti Control's lead inbox (docs/CONTROL.md): one inbox for every
// prospect conversation, whatever the way in (WhatsApp, HighLevel, a partner,
// the chat signup, by hand). Four views: the inbox (list and conversation),
// the pipeline, the lead quality numbers and the lead autopilot's switch.
// Who sees what: an administrator every lead; sales theirs and the ones
// nobody has yet (the database's read policy says the same).

type Tab = "inbox" | "pipeline" | "numbers" | "autopilot";
const TABS: readonly Tab[] = ["inbox", "pipeline", "numbers", "autopilot"];

export default function LeadsPage() {
  const { ready, now, viewer, can, locale, members } = useStaff();
  const t = useTx();
  const data = useMemo(() => getLeadData(viewer, locale), [viewer, locale]);
  const [list, setList] = useState<LeadList | null>(null);
  const [failed, setFailed] = useState(false);
  const [tab, setTab] = useState<Tab>("inbox");
  const [filter, setFilter] = useState<LeadFilter>("all");
  const [priority, setPriority] = useState(false);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [appUrl, setAppUrl] = useState("https://credalti.com");

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const v = params.get("vista");
    if (v && (TABS as readonly string[]).includes(v)) setTab(v as Tab);
    const f = params.get("filtro");
    if (f && (LEAD_FILTERS_ORDER as readonly string[]).includes(f)) setFilter(f as LeadFilter);
    setPriority(params.get("prioridad") === "1");
    setSelected(params.get("lead"));
    setAppUrl(window.location.origin);
  }, []);

  const works = ready && can("leads.work");
  const load = useCallback(async () => {
    try {
      setList(await data.list());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [data]);
  useEffect(() => {
    if (works) void load();
  }, [works, load]);

  const go = (next: { tab?: Tab; lead?: string | null }) => {
    const nextTab = next.tab ?? tab;
    const lead = next.lead === undefined ? selected : next.lead;
    setTab(nextTab);
    setSelected(lead);
    const params = new URLSearchParams();
    if (nextTab !== "inbox") params.set("vista", nextTab);
    if (priority) params.set("prioridad", "1");
    if (filter !== "all") params.set("filtro", filter);
    if (lead) params.set("lead", lead);
    window.history.replaceState(null, "", `/equipo/leads${params.size ? `?${params.toString()}` : ""}`);
  };

  if (!ready) return null;
  if (!can("leads.work")) return <NoAccess title={t("Prospectos", "Leads")} reason={deniedReason("leads.work", locale)} />;

  const leads = list?.leads ?? [];
  const sorted = sortLeads(leads);
  const filtered = filterLeads(sorted, filter, viewer?.handle ?? null, search);
  const queue = priorityLeads(filtered, now);
  const shown = priority ? queue : filtered;
  const byStage = countByStage(leads);
  const counts: Partial<Record<LeadFilter, number>> = {
    all: filterLeads(leads, "all", viewer?.handle ?? null).length,
    waiting: leads.filter(needsHumanReply).length,
    mine: leads.filter((l) => l.salesperson === viewer?.handle).length,
    unassigned: leads.filter((l) => !l.salesperson).length,
    ...byStage,
  };
  const salesMembers = members.filter((m) => m.active && !m.pending && (m.role === "sales" || m.role === "admin")).map((m) => ({ handle: m.handle, name: m.name }));
  const memberNames = new Map(members.map((m) => [m.handle, m.name.split(" ")[0] ?? m.handle]));
  const tabLabel: Record<Tab, string> = {
    inbox: t("Bandeja", "Inbox"),
    pipeline: t("Etapas", "Pipeline"),
    numbers: t("Números", "Numbers"),
    autopilot: t("Piloto automático", "Autopilot"),
  };

  return (
    <main className="animate-rise">
      {/* On a phone an open conversation takes the screen (ALTO's): the title and the tabs step aside; «← Leads» brings them back. */}
      <div className={`flex-wrap items-end justify-between gap-3 ${selected && tab === "inbox" ? "hidden md:flex" : "flex"}`}>
        <div>
          <h1 className="page-title">{t("Prospectos", "Leads")}</h1>
          <p className="mt-1 text-[15px] leading-relaxed text-slate-500">
            {t("Cada conversación con un prospecto, venga de donde venga. Solo una persona mueve un prospecto de etapa.", "Every lead conversation, wherever it came from. Only a person moves a lead's stage.")}
          </p>
        </div>
      </div>

      <div className={`-mx-1 mt-4 gap-1.5 overflow-x-auto px-1 [scrollbar-width:none] ${selected && tab === "inbox" ? "hidden md:flex" : "flex"}`} role="tablist" aria-label={t("Vista", "View")}>
        {TABS.map((v) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={tab === v}
            onClick={() => go({ tab: v })}
            className={pillTab(tab === v)}
            data-testid={`tab-${v}`}
          >
            {tabLabel[v]}
            {v === "inbox" && counts.waiting ? <span className="inline-flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-red-600 px-1.5 text-[11.5px] text-white tabular-nums">{counts.waiting}</span> : null}
          </button>
        ))}
      </div>

      {failed && (
        <p className="card mt-4 px-5 py-4 text-[14px] text-slate-600" role="alert">
          {t("No se pudieron leer los prospectos ahora. Intenta de nuevo en un momento.", "The leads couldn't be read right now. Try again in a moment.")}
        </p>
      )}

      {tab === "inbox" && leads.length > 0 && (
        <div className={`mt-4 ${selected ? "hidden md:block" : ""}`}>
          <SafeBoundary>
            <QualityStrip leads={leads} now={now} onMore={() => go({ tab: "numbers" })} />
          </SafeBoundary>
        </div>
      )}

      {tab === "inbox" && (
        <div className={`grid grid-cols-[minmax(0,1fr)] items-start gap-4 md:mt-4 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] ${selected ? "" : "mt-4"}`}>
          <section className={`${selected ? "hidden md:block" : ""} min-w-0`} aria-label={t("Lista de prospectos", "Lead list")}>
            <div className="mb-2">
              <label htmlFor="lead-search" className="sr-only">
                {t("Buscar", "Search")}
              </label>
              <div className="flex h-11 items-center gap-2 rounded-[12px] border border-slate-300 bg-white px-3.5 focus-within:border-amber-500">
                <Icon name="search" size={17} className="text-slate-400" />
                <input id="lead-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("Nombre, número o CR-…", "Name, number or CR-…")} className="h-full min-w-0 flex-1 bg-transparent text-[16px] outline-none" />
              </div>
            </div>
            <FilterBar filter={filter} onFilter={setFilter} counts={counts} />
            <div className="mt-1 rounded-xl border border-slate-200 bg-white p-2">
              <div className="flex gap-1" role="group" aria-label={t("Ordenar prospectos", "Sort leads")}>
                <button type="button" aria-pressed={!priority} className={`${pillTab(!priority)} flex-1`} onClick={() => setPriority(false)}>
                  {t("Recientes", "Recent")} · {filtered.length}
                </button>
                <button type="button" aria-pressed={priority} className={`${pillTab(priority)} flex-1`} onClick={() => setPriority(true)} data-testid="lead-priority">
                  {t("Por atender", "Follow up")} · {queue.length}
                </button>
              </div>
              {priority && <p className="px-2 pt-2 text-xs leading-relaxed text-slate-600">
                {t("Primero las solicitudes de atención personal, luego las ventanas por cerrar y las respuestas pendientes más antiguas.", "Personal requests first, then closing reply windows and the oldest unanswered messages.")}
              </p>}
            </div>
            <SafeBoundary>
              <ul className="card mt-2 overflow-hidden" data-testid="lead-list">
                {!list ? (
                  <li className="px-4 py-5 text-sm text-slate-600" role="status">
                    {failed ? <button type="button" onClick={() => void load()} className="font-semibold text-blue-700 underline">{t("Reintentar", "Retry")}</button> : t("Cargando conversaciones…", "Loading conversations…")}
                  </li>
                ) : shown.length === 0 ? (
                  <li>
                    <EmptyState pose={leads.length === 0 ? "phone" : "thinking"} title={leads.length === 0 ? t("Todavía no hay prospectos", "No leads yet") : t("Nadie con este filtro", "Nobody with this filter")}>
                      {leads.length === 0
                        ? t("Aparecen aquí en cuanto alguien escribe por WhatsApp, llena un formulario de HighLevel, lo refiere un socio o empieza el registro con Alti.", "They show up here as soon as someone writes on WhatsApp, fills a HighLevel form, is referred by a partner or starts the chat signup.")
                        : null}
                    </EmptyState>
                  </li>
                ) : (
                  shown.map((lead) => <LeadRow key={lead.id} lead={lead} now={now} selected={lead.id === selected} onOpen={() => go({ lead: lead.id })} members={memberNames} />)
                )}
              </ul>
            </SafeBoundary>
          </section>
          <section className={`${selected ? "" : "hidden md:block"} min-w-0`}>
            {selected ? (
              <SafeBoundary key={selected}>
                <LeadConversation leadId={selected} whatsappReady={list?.whatsapp === true} data={data} viewer={viewer} can={can} now={now} members={salesMembers} templates={list?.templates ?? []} answers={list?.answers ?? []} onChanged={load} onBack={() => go({ lead: null })} />
              </SafeBoundary>
            ) : (
              <div className="card flex min-h-64 items-center justify-center">
                <EmptyState pose="phone" title={t("Elige una conversación de la lista.", "Pick a conversation from the list.")}>
                  {t("Cada conversación trae sus datos, las respuestas guardadas y «Sugerir respuesta».", "Each conversation carries its details, the saved answers and “Suggest reply”.")}
                </EmptyState>
              </div>
            )}
          </section>
        </div>
      )}

      {tab === "pipeline" && (
        <div className="mt-4">
          <SafeBoundary>
            <LeadPipeline
              leads={leads}
              now={now}
              onOpen={(id) => go({ tab: "inbox", lead: id })}
              onMove={async (id, to) => {
                await data.move(id, to);
                await load();
              }}
            />
          </SafeBoundary>
        </div>
      )}

      {tab === "numbers" && (
        <div className="mt-4">
          <SafeBoundary>
            <LeadNumbers leads={leads} now={now} />
          </SafeBoundary>
        </div>
      )}

      {tab === "autopilot" && (
        <div className="mt-4">
          <SafeBoundary>
            <LeadAutopilotPanel data={data} canManage={can("autopilot.manage")} appUrl={appUrl} />
          </SafeBoundary>
        </div>
      )}

      {data.demo && (
        <p className="mt-4 px-1 text-xs leading-relaxed text-slate-500">
          {t("Demo: los prospectos son inventados y no se envía nada por WhatsApp. Lo que hagas se guarda solo en este navegador.", "Demo: the leads are made up and nothing is sent on WhatsApp. What you do is kept only in this browser.")}
        </p>
      )}
    </main>
  );
}
