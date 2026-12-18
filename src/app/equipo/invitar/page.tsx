"use client";

import { useEffect, useMemo, useState } from "react";
import { ALL_STATES } from "@/lib/compliance/states";
import { useOpenStates } from "@/lib/compliance/useOpenStates";
import {
  buildInvitePath,
  GOALS,
  inviteMessage,
  salesRules,
  type GoalKey,
} from "@/lib/sales/invite";
import Link from "next/link";
import { householdInviteMessage } from "@/lib/household/household";
import { partnerCodeOf } from "@/lib/leads/source";
import { deniedReason } from "@/lib/staff/permissions";
import { useStaff } from "@/lib/staff/useStaff";
import { NoAccess, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/staff/ui";
import HouseholdMemberCard from "@/components/staff/HouseholdMember";
import type { StaffClient } from "@/lib/staff/types";
import { useTx } from "@/lib/staff/i18n/StaffLocale";
import { getLeadData } from "@/lib/leads/data";
import { leadLanguage } from "@/lib/leads/inbox";
import OptionComparison from "@/components/service/OptionComparison";
import { useDiyOffered } from "@/components/service/DiyOfferProvider";
import NotLaunchedBadge from "@/components/staff/NotLaunchedBadge";
import { OPTION_NAME, OPTION_SUBTITLE, SERVICE_OPTIONS, type ServiceOption } from "@/lib/service/options";
import { getPlanCatalogue } from "@/lib/billing/planData";
import { monitoringNote, optionPricesFrom, type OptionPrice } from "@/lib/site/planText";

// The salesperson's side of the handoff. After the WhatsApp conversation they
// fill in four things and get a personal link plus a ready message. The
// customer opens it and lands on a welcome screen with those answers filled in.
// Under the message are the reminders for the conversation: what may be said
// about the service (the process) and what may not (results, the customer's
// decisions, pressure, payment by phone). The lists live in sales/invite.ts.
//
// Opened from a client's page (/equipo/invitar?cliente=<id>) the name, state
// and goal arrive filled in. Only the id travels in the address;
// the details are looked up here, so no personal data sits in a URL. The look
// up goes through the viewer's permissions: only a client they may see fills in.

const field =
  "h-12 w-full rounded-2xl bg-white px-4 text-[16px] text-slate-900 shadow-[0_0_0_1px_rgba(0,0,0,0.08)] outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-blue-300";
const label = "block pb-1.5 text-[13px] font-semibold uppercase tracking-wide text-slate-500";
const STATES = ["TX", ...ALL_STATES.filter((s) => s !== "TX")];
const ME = "bonalti.salesName";

export default function Invitar() {
  // The states opened in /equipo/estados.
  const openStates = useOpenStates();
  const { data, ready: loaded, viewer, can, locale, team, members, reload } = useStaff();
  const t = useTx();
  const [me, setMe] = useState("");
  const [name, setName] = useState("");
  const [goal, setGoal] = useState<GoalKey>("general");
  const [state, setState] = useState("");
  const [permission, setPermission] = useState(false);
  const [eligibility, setEligibility] = useState<"checking" | "ok" | "blocked">("checking");
  const [confirmation, setConfirmation] = useState<"idle" | "saving" | "saved" | "error">("idle");
  // The client's language: the app opens in it and the message is written in it. English unless you talked in Spanish.
  const [lang, setLang] = useState<"en" | "es">("en");
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState<"link" | "message" | null>(null);
  const [owner, setOwner] = useState<string | null>(null);
  const [relative, setRelative] = useState<string | null>(null);
  const [partner, setPartner] = useState<string | null>(null);
  const [leadId, setLeadId] = useState<string | null>(null);
  // The person the page was opened for: a household member can be added for them.
  const [record, setRecord] = useState<StaffClient | null>(null);
  // The option the client said they want (docs/SERVICE-OPTIONS.md). Nothing by default: they choose in the app.
  const [chosenOption, setOption] = useState<ServiceOption | null>(null);
  // Credalti DIY offered to the public (the switch on /equipo/planes). Until then an invitation is for Credalti Complete:
  // no option to preset, no comparison, and the message describes Complete.
  const diy = useDiyOffered();
  const option = diy ? chosenOption : null;
  const [comparing, setComparing] = useState(false);
  const [prices, setPrices] = useState<Record<ServiceOption, OptionPrice | null>>({ full_service: null, diy: null });

  useEffect(() => {
    setOrigin(window.location.origin);
    try {
      setMe(window.localStorage.getItem(ME) ?? "");
    } catch {
      // ignore
    }
  }, []);

  // The prices in the comparison: the offered plans, for whoever may read the catalogue; else "Price set by the team".
  const mayReadPlans = loaded && !data.demo && can("billing.plans");
  useEffect(() => {
    if (!mayReadPlans) return;
    let live = true;
    void getPlanCatalogue()
      .list()
      .then(({ plans }) => {
        if (live) setPrices(optionPricesFrom(plans, lang));
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [mayReadPlans, lang]);

  // The member using the console signs the invitation; then the client, when the page came from their file.
  useEffect(() => {
    if (!loaded) return;
    if (viewer) setMe(viewer.name.split(" ")[0] ?? "");
    // Resolve exactly one recipient. A linked lead always wins over a
    // separate cliente parameter, preventing a mismatched record and link.
    let cancelled = false;
    const params = new URLSearchParams(window.location.search);
    const fromLead = params.get("lead");
    const clientId = params.get("cliente");
    if (!fromLead && !clientId) {
      setEligibility("ok");
      return;
    }
    setEligibility("checking");
    void (async () => {
      let id = fromLead;
      const client = !fromLead && clientId ? await data.getClient(clientId) : null;
      if (cancelled) return;
      // Signed clients can still add a household member from their record.
      if (client) setRecord(client);
      if (!data.demo) {
        const response = await fetch("/api/staff/prospects", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action: "check", ...(fromLead ? { leadId: fromLead } : { id: clientId }) }),
        });
        if (!response.ok) throw new Error("Invitation not available");
        const status = await response.json() as { leadId?: string; invitedAt?: string | null };
        if (!status.leadId || cancelled) throw new Error("Missing lead");
        id = status.leadId;
        if (status.invitedAt) setConfirmation("saved");
      }
      if (cancelled) return;
      if (id) setLeadId(id);
      if (fromLead) {
        const thread = await getLeadData(viewer, locale).thread(fromLead);
        const lead = thread?.lead;
        if (cancelled) return;
        if (!lead || lead.optedOutAt || lead.signedAt) throw new Error("Invitation not available");
        if (lead.invitedAt) setConfirmation("saved");
        setOwner(lead.salesperson);
        if (lead.name) setName(lead.name.split(" ")[0] ?? "");
        if (lead.state && (ALL_STATES as readonly string[]).includes(lead.state)) setState(lead.state);
        if (GOALS.some((g) => g.key === lead.goal)) setGoal(lead.goal as GoalKey);
        setLang(leadLanguage(lead));
        if (lead.firstTouch.partnerCode) setPartner(lead.firstTouch.partnerCode);
      } else if (clientId) {
        if (!client) throw new Error("Client unavailable");
        setName(client.firstName);
        setOwner(client.salesperson);
        const language = params.get("lang");
        setLang(language === "es" || language === "en" ? language : client.locale === "es" ? "es" : "en");
        if (params.get("familiar") === "1" && client.household?.partnerName) {
          setRelative(client.household.partnerName.split(" ")[0] ?? null);
        }
        if ((ALL_STATES as readonly string[]).includes(client.state)) setState(client.state);
        if (GOALS.some((g) => g.key === client.goal)) setGoal(client.goal as GoalKey);
        setPartner(partnerCodeOf(client.leadSource));
      }
      if (!cancelled) setEligibility("ok");
    })().catch(() => { if (!cancelled) setEligibility("blocked"); });
    return () => { cancelled = true; };
  }, [loaded, viewer, data, locale]);

  // With a database, the link credits the member by their handle (staff_members.handle): it becomes the
  // client's profiles.referred_by, which is what lets a salesperson see the people they brought in (migration 0012).
  const handle = members.some((m) => m.active && !m.pending && m.role !== "specialist" && m.handle === owner)
    ? owner : !data.demo && viewer ? viewer.handle : undefined;
  const url = useMemo(
    () => origin + buildInvitePath({ name, goal, state, refName: me, ref: handle, partner, lang, option }),
    [origin, name, goal, state, me, handle, partner, lang, option],
  );
  const markInvited = async () => {
    if (!leadId || !ready || confirmation === "saving") return;
    setConfirmation("saving");
    const result = await getLeadData(viewer, locale).invited(leadId, state).catch(() => null);
    setConfirmation(result?.ok ? "saved" : "error");
  };
  const message = useMemo(() => relative
    ? householdInviteMessage(name, relative, url, lang)
    : inviteMessage({ name, option }, url, lang), [name, option, url, lang, relative]);
  const open = openStates.ready && openStates.status(state) === "open";
  const ready = eligibility === "ok" && open && permission && me.trim().length >= 2 && name.trim().length >= 2;

  const copy = async (what: "link" | "message") => {
    try {
      await navigator.clipboard.writeText(what === "link" ? url : message);
      setCopied(what);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      // Clipboard blocked: the text is on screen to select by hand.
    }
  };

  if (loaded && !can("clients.invite")) return <NoAccess title={t("Invitar a un cliente", "Invite a client")} reason={deniedReason("clients.invite", locale)} />;

  return (
    <main className="animate-rise mx-auto max-w-md pb-6">
      <h1 className="page-title">{t("Invitar a un cliente", "Invite a client")}</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-slate-500">
        {t(
          "Llena esto al terminar la conversación. El cliente abre el enlace y ya no repite sus respuestas.",
          "Fill this in when the conversation ends. The client opens the link and doesn't have to repeat their answers.",
        )}
      </p>

      <div className="mt-6 space-y-4">
        <div>
          <label className={label} htmlFor="me">{t("Tu nombre", "Your name")}</label>
          <input
            id="me"
            className={field}
            value={me}
            onChange={(e) => {
              setMe(e.target.value);
              try {
                window.localStorage.setItem(ME, e.target.value);
              } catch {
                // ignore
              }
            }}
            placeholder="Ana"
            autoComplete="given-name"
          />
        </div>
        <div>
          <label className={label} htmlFor="name">{t("Nombre del cliente", "Client's name")}</label>
          <input id="name" className={field} value={name} onChange={(e) => setName(e.target.value)} placeholder="María" />
        </div>
        <div>
          <label className={label} htmlFor="goal">{t("Su meta", "Their goal")}</label>
          <select id="goal" className={field} value={goal} onChange={(e) => setGoal(e.target.value as GoalKey)}>
            {GOALS.map((g) => (
              <option key={g.key} value={g.key}>{t(g.label, g.labelEn)}</option>
            ))}
          </select>
        </div>
        <div>
          <label className={label} htmlFor="lang">{t("Idioma del cliente", "Client's language")}</label>
          <select id="lang" className={field} value={lang} onChange={(e) => setLang(e.target.value === "es" ? "es" : "en")}>
            <option value="en">{t("Inglés", "English")}</option>
            <option value="es">{t("Español", "Spanish")}</option>
          </select>
          <p className="mt-1.5 text-[13px] text-slate-500">{t("La app y el mensaje van en este idioma. El cliente puede cambiarlo en la app.", "The app and the message go in this language. The client can change it in the app.")}</p>
        </div>
        <div>
          <label className={label} htmlFor="state">{t("Estado donde vive", "State they live in")}</label>
          <select id="state" className={field} value={state} onChange={(e) => setState(e.target.value)}>
            <option value="">{t("Elige el estado", "Choose a state")}</option>
            {STATES.map((s) => (
              <option key={s} value={s}>{s === "TX" ? "Texas (TX)" : s}</option>
            ))}
          </select>
          {state && openStates.ready && !open && (
            <p className="mt-2 rounded-2xl bg-amber-50 px-4 py-3 text-[14px] leading-snug text-amber-700">
              {t(`Todavía no aceptamos invitaciones en ${state}.`, `We cannot invite people in ${state} yet.`)}
            </p>
          )}
        </div>
        {!diy && (
          <p className="flex flex-wrap items-center gap-2 rounded-2xl bg-slate-50 px-4 py-3 text-[13.5px] leading-snug text-slate-600" data-testid="invite-complete-only">
            <span>{t("Las invitaciones son para Credalti Complete.", "Invitations are for Credalti Complete.")}</span>
            <span>
              {OPTION_NAME.diy[locale]} <NotLaunchedBadge />
            </span>
          </p>
        )}
        {diy && (
        <fieldset data-testid="invite-option">
          <legend className={label}>{t("La opción que quiere", "The option they want")}</legend>
          <div className="space-y-2">
            {([null, ...SERVICE_OPTIONS] as Array<ServiceOption | null>).map((o) => (
              <label key={o ?? "none"} className="flex min-h-12 cursor-pointer items-start gap-3 rounded-2xl bg-white px-4 py-3 shadow-[0_0_0_1px_rgba(0,0,0,0.08)] has-[:checked]:ring-2 has-[:checked]:ring-blue-300">
                <input type="radio" name="option" className="mt-1 h-4 w-4 accent-blue-700" checked={option === o} onChange={() => setOption(o)} />
                <span className="min-w-0">
                  <span className="block text-[15px] font-medium text-slate-900">{o ? OPTION_NAME[o][locale] : t("Todavía no decide: elige en la app", "Hasn't decided: they choose in the app")}</span>
                  {o && <span className="block text-[13px] text-slate-500">{OPTION_SUBTITLE[o][locale]}</span>}
                </span>
              </label>
            ))}
          </div>
          <p className="mt-1.5 text-[13px] leading-snug text-slate-500">
            {t(
              "Solo deja lista la opción que la persona ya eligió. Explica la diferencia si pregunta; nunca empujes una. En la app ve las dos lado a lado y puede cambiar.",
              "Only preset the option the person already chose. Explain the difference if they ask; never push one. In the app they see both side by side and can change.",
            )}
          </p>
          <button type="button" onClick={() => setComparing(!comparing)} aria-expanded={comparing} className="mt-1 inline-flex min-h-11 items-center text-[14px] font-medium text-blue-700 underline-offset-2 hover:underline" data-testid="invite-compare">
            {comparing ? t("Ocultar la comparación", "Hide the comparison") : t("Ver las dos lado a lado", "See both side by side")}
          </button>
          {comparing && (
            <div className="mt-2">
              <OptionComparison locale={lang} prices={prices} monitoring={monitoringNote(lang)} chosen={option} headingLevel={3} />
              <p className="mt-1.5 text-[12.5px] text-slate-500">{t("Así lo ve el cliente, en su idioma.", "This is how the client sees it, in their language.")}</p>
            </div>
          )}
        </fieldset>
        )}
        <div>
          <label className="flex items-start gap-3 text-[15px] text-slate-700">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={permission}
              onChange={(e) => setPermission(e.target.checked)} disabled={eligibility !== "ok" || !open} />
            <span>{t("Confirmé su permiso para enviar esta invitación por el medio elegido.", "I confirmed permission to send this invitation through the selected channel.")}</span>
          </label>
          <p className="mt-2 text-[13px] text-slate-600">{t(
            "Usa la bandeja de Credalti para WhatsApp. Pasadas 24 horas solo se permiten plantillas aprobadas.",
            "Use the Credalti inbox for WhatsApp. After 24 hours only approved templates are allowed.",
          )}</p>
          {eligibility === "blocked" && (
            <p role="alert" className="mt-2 text-sm text-red-700">{t(
              "No se pudo verificar la invitación. Revisa el prospecto, su estado y sus preferencias antes de continuar.",
              "Could not verify this invitation. Check the lead, state and contact preferences before continuing.",
            )}</p>
          )}
          {partner && (
            <p className="mt-2 rounded-2xl bg-blue-50 px-4 py-3 text-[14px] leading-snug text-blue-700" data-testid="invite-partner">
              {t(
                `Lo refirió un socio: el enlace lleva su código (${partner}) para que quede registrado.`,
                `A partner referred them: the link carries their code (${partner}) so it's recorded.`,
              )}
            </p>
          )}
        </div>
      </div>

      <section className="card mt-6 p-5">
        <p className={label}>{t("Mensaje listo para enviar", "Message ready to send")}</p>
        <p className="whitespace-pre-line break-words text-[15px] leading-relaxed text-slate-900">
          {ready
            ? // The link may break at any character, so a break never reads as a hyphen in the address.
              message.split(url).flatMap((part, i) =>
                i === 0 ? [part] : [<span key={i} className="break-all">{url}</span>, part],
              )
            : t("Confirma los nombres, el estado y el permiso para ver el mensaje.", "Confirm both names, the state and permission to preview the message.")}
        </p>
      </section>

      <div className="mt-4 space-y-3">
        <button type="button" disabled={!ready} onClick={() => copy("message")} className={`${PRIMARY_BUTTON} w-full`}>
          {copied === "message" ? t("Mensaje copiado", "Message copied") : t("Copiar mensaje", "Copy message")}
        </button>
        <button
          type="button"
          disabled={!ready}
          onClick={() => copy("link")}
          className={`${SECONDARY_BUTTON} w-full`}
        >
          {copied === "link" ? t("Enlace copiado", "Link copied") : t("Copiar solo el enlace", "Copy just the link")}
        </button>
        {leadId && <Link href={`/equipo/leads?lead=${encodeURIComponent(leadId)}`} className={`${SECONDARY_BUTTON} w-full`}>
          {t("Abrir conversación en Credalti", "Open conversation in Credalti")}
        </Link>}
        {leadId && confirmation !== "saved" && (
          <div className="rounded-2xl bg-blue-50 p-4 text-sm text-blue-950">
            <p>{t("Copiar no envía la invitación. Confirma solo después de enviarla.", "Copying does not send this invitation. Confirm only after you send it.")}</p>
            <button type="button" className={`${SECONDARY_BUTTON} mt-3 w-full`} disabled={!ready || confirmation === "saving"} onClick={() => void markInvited()}>
              {confirmation === "saving" ? t("Guardando…", "Saving…") : t("Confirmo que ya la envié", "I confirm I sent it")}
            </button>
          </div>
        )}
        {confirmation === "saved" && <p role="status" className="text-sm text-green-800">{data.demo
          ? t("Simulación guardada en este navegador.", "Simulation saved in this browser.")
          : t("La invitación ya está registrada.", "This invitation is recorded.")}</p>}
        {confirmation === "error" && <p role="alert" className="text-sm text-red-700">{t(
          "No se pudo verificar el registro. Revisa el prospecto antes de volver a confirmar. No la envíes de nuevo.",
          "Could not verify the record. Review the lead before confirming again. Do not resend.",
        )}</p>}
      </div>

      {record && viewer && can("clients.add") && (
        <section className="mt-8" data-testid="invite-household">
          <p className={label}>{t("Su hogar", "Their household")}</p>
          <HouseholdMemberCard primary={record} viewer={viewer} team={team} members={members} initiallyOpen={new URLSearchParams(typeof window === "undefined" ? "" : window.location.search).get("hogar") === "1"} onAdded={reload} />
        </section>
      )}

      <section className="mt-8" data-testid="sales-may-say">
        <p className={label}>{t("Lo que sí puedes decir", "What you can say")}</p>
        <ul className="card divide-y divide-slate-100 text-[15px] leading-snug text-slate-700">
          {salesRules(locale, diy).may.map((rule) => (
            <li key={rule} className="px-5 py-3.5">{rule}</li>
          ))}
        </ul>
      </section>

      <section className="mt-6" data-testid="sales-may-not-say">
        <p className={label}>{t("Lo que no puedes decir ni hacer", "What you can't say or do")}</p>
        <ul className="card divide-y divide-slate-100 text-[15px] leading-snug text-slate-700">
          {salesRules(locale, diy).mayNot.map((rule) => (
            <li key={rule} className="px-5 py-3.5">{rule}</li>
          ))}
        </ul>
      </section>
    </main>
  );
}
