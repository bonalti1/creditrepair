"use client";

import { useCallback, useEffect, useState } from "react";
import { auditSendOptions, auditTeamHref, generateAudit, listAudits, sendAuditTo, type AuditTarget } from "@/lib/audits/data";
import { AUDITS_CHANGED_EVENT } from "@/lib/audits/demoStore";
import type { AuditLocale } from "@/lib/audits/leadAudit";
import { auditEventLine, type AuditEvent, type AuditRecord, type AuditSendChannel, type AuditSendOptions, type AuditSendResult } from "@/lib/audits/types";
import { shortDateTime } from "@/lib/staff/format";
import { useStaffLocale, useTx } from "@/lib/staff/i18n/StaffLocale";
import Icon from "@/components/Icon";
import { DemoNote, GOLD_ROW_BUTTON, pillTab, QUIET_BUTTON, ROW_BUTTON } from "@/components/staff/ui";
import StaffDialog from "./StaffDialog";

// «Generate Lead Audit» and «Send Audit to Lead» (docs/LIVE-FUNNEL.md "The Lead
// Audit"): on a /live review (/equipo/revisiones, beside the personal video)
// and on a client's page. One click makes a printable EN or ES audit of the
// person's report (their language by default); «Open PDF view» shows it as
// they will see it; «Send» emails the private link (only with their consent,
// the server sends it) or gives the WhatsApp message and a wa.me link the
// teammate opens and sends themselves. Never SMS. Each step goes on the
// timeline. In the demo the exact words are shown and nothing is sent.

export default function LeadAuditPanel({
  target,
  defaultLocale,
  teammate,
  demo,
  personLabel,
  framed = true,
}: {
  target: AuditTarget;
  defaultLocale: AuditLocale;
  teammate: string;
  demo: boolean;
  /** "Lead" or "Client", in the console's language, for the button. */
  personLabel: string;
  /** Its own thin frame (inside a review's card); false when it is a card's whole content. */
  framed?: boolean;
}) {
  const t = useTx();
  const { locale: consoleLocale } = useStaffLocale();
  const [locale, setLocale] = useState<AuditLocale>(defaultLocale);
  const [audits, setAudits] = useState<AuditRecord[]>([]);
  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [sending, setSending] = useState<AuditRecord | null>(null);
  const subject = target.kind === "lead" ? target.leadId : target.client.id;

  const load = useCallback(async () => {
    const result = await listAudits(target);
    setAudits(result.audits);
    setEvents(result.events);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subject]);

  useEffect(() => {
    void load();
    const again = () => void load();
    window.addEventListener(AUDITS_CHANGED_EVENT, again);
    return () => window.removeEventListener(AUDITS_CHANGED_EVENT, again);
  }, [load]);

  const WHY: Record<string, string> = {
    not_ready: t("El reporte todavía no se termina de leer.", "The report isn't read yet."),
    no_report: t("Todavía no hay reporte en su expediente.", "There's no report in their file yet."),
    not_found: t("No encontramos ese reporte, o tu rol no lo ve.", "We couldn't find that report, or your role doesn't see it."),
    unreadable: t("La lectura guardada no se pudo usar.", "The stored reading couldn't be used."),
    offline: t("No pudimos conectar. Intenta de nuevo.", "We couldn't connect. Try again."),
  };

  const generate = async () => {
    setBusy(true);
    setNotice(null);
    const result = await generateAudit(target, locale, teammate);
    setBusy(false);
    if (!result.ok) {
      setNotice({ tone: "error", text: WHY[result.code] ?? t("No se pudo generar. Nada cambió.", "It couldn't be generated. Nothing changed.") });
      return;
    }
    setNotice({ tone: "ok", text: t(`Auditoría lista (${locale.toUpperCase()}). Ábrela para imprimirla o guardarla en PDF.`, `Audit ready (${locale.toUpperCase()}). Open it to print or save as PDF.`) });
    await load();
  };

  const newest = audits.find((audit) => audit.locale === locale) ?? null;
  return (
    <div className={framed ? "rounded-[12px] border hairline px-3.5 py-3" : ""} data-testid="lead-audit-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[14px] font-semibold text-slate-900">
          <Icon name="doc" size={16} className="mr-1.5 inline-block align-[-3px] text-slate-500" />
          {t("Auditoría para el prospecto", "Lead Audit")}
        </p>
        <div className="flex gap-1" role="group" aria-label={t("Idioma de la auditoría", "Audit language")}>
          {(["en", "es"] as const).map((l) => (
            <button key={l} type="button" aria-pressed={locale === l} onClick={() => setLocale(l)} className={pillTab(locale === l)} data-testid={`audit-locale-${l}`}>
              {l === "en" ? "English" : "Español"}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-1 text-[12.5px] leading-snug text-slate-500">
        {t(
          "Una auditoría para imprimir o guardar en PDF: sus 3 burós hoy, las cuentas que quizá quiera revisar y los siguientes pasos. No dice qué es inexacto: eso lo decide la persona.",
          "A printable audit (save as PDF): their 3-bureau snapshot, the items they may want to review and next steps. It doesn't say what's inaccurate: the person decides that.",
        )}
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={GOLD_ROW_BUTTON} disabled={busy} onClick={() => void generate()} data-testid="audit-generate">
          {busy ? t("Generando…", "Generating…") : t("Generar auditoría", "Generate Lead Audit")}
        </button>
        {newest && (
          <>
            <a href={auditTeamHref(newest)} target="_blank" rel="noopener" className={ROW_BUTTON} data-testid="audit-open">
              {t("Ver PDF", "Open PDF view")}
            </a>
            <button type="button" className={ROW_BUTTON} onClick={() => setSending(newest)} data-testid="audit-send">
              {t(`Enviar al ${personLabel.toLowerCase()}`, `Send Audit to ${personLabel}`)}
            </button>
          </>
        )}
      </div>
      {notice && (
        <p className={`mt-2 text-[13px] font-medium ${notice.tone === "ok" ? "text-green-700" : "text-red-700"}`} role={notice.tone === "error" ? "alert" : "status"}>
          {notice.text}
        </p>
      )}
      {newest && (
        <p className="mt-2 text-[12.5px] text-slate-500" data-testid="audit-newest">
          {t("Última", "Latest")}: {newest.locale.toUpperCase()} · {shortDateTime(newest.createdAt, consoleLocale)} · {newest.createdBy}
          {newest.sentAt ? ` · ${t("enviada", "sent")} ${shortDateTime(newest.sentAt, consoleLocale)}` : ""}
          {newest.openedAt ? ` · ${t("abierta", "opened")} ${shortDateTime(newest.openedAt, consoleLocale)}` : ""}
        </p>
      )}
      {events.length > 0 && (
        <details className="mt-2" open={demo}>
          <summary className="inline-flex min-h-11 cursor-pointer items-center text-[13px] font-semibold text-blue-700 md:min-h-8">{t("Historial de la auditoría", "Audit timeline")}</summary>
          <ul className="mt-1 space-y-0.5 text-[12.5px] leading-snug text-slate-600" data-testid="audit-timeline">
            {[...events].reverse().slice(0, 12).map((e) => (
              <li key={e.id} className="tabular-nums">
                {shortDateTime(e.at, consoleLocale)} · {auditEventLine(e, consoleLocale)}
              </li>
            ))}
          </ul>
        </details>
      )}
      {sending && <SendDialog target={target} audit={sending} teammate={teammate} demo={demo} personLabel={personLabel} onClose={() => setSending(null)} onSent={() => void load()} />}
    </div>
  );
}

function SendDialog({ target, audit, teammate, demo, personLabel, onClose, onSent }: { target: AuditTarget; audit: AuditRecord; teammate: string; demo: boolean; personLabel: string; onClose: () => void; onSent: () => void }) {
  const t = useTx();
  const [options, setOptions] = useState<AuditSendOptions | null | "loading">("loading");
  const [busy, setBusy] = useState<AuditSendChannel | null>(null);
  const [result, setResult] = useState<AuditSendResult | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void auditSendOptions(target, audit).then((o) => live && setOptions(o));
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audit.id]);

  const EMAIL_WHY: Record<AuditSendOptions["email"], string> = {
    ready: "",
    no_email: t("No dejó un correo.", "They didn't leave an email."),
    no_consent: t("No aceptó recibir correos.", "They didn't agree to email."),
    opted_out: t("Pidió que no le escribamos (BAJA/STOP).", "They asked us to stop writing (STOP)."),
    not_configured: t("El correo no está configurado en el servidor (EMAIL_API_KEY, EMAIL_FROM, UNSUBSCRIBE_SECRET, NEXT_PUBLIC_COMPANY_ADDRESS).", "Email isn't set up on the server (EMAIL_API_KEY, EMAIL_FROM, UNSUBSCRIBE_SECRET, NEXT_PUBLIC_COMPANY_ADDRESS)."),
  };
  const WHATSAPP_WHY: Record<AuditSendOptions["whatsapp"], string> = {
    ready: "",
    no_phone: t("No hay teléfono registrado.", "No phone number is on file."),
    no_consent: t("No consta autorización para WhatsApp.", "No WhatsApp permission is on file."),
    opted_out: EMAIL_WHY.opted_out,
  };
  const FAIL: Record<string, string> = { ...EMAIL_WHY, ...WHATSAPP_WHY, no_consent: t("No consta autorización para ese canal.", "No permission is on file for that channel."), words: t("El mensaje no pasó las reglas de lo que decimos.", "The message didn't pass our wording rules."), offline: t("No pudimos conectar.", "We couldn't connect.") };

  const send = async (channel: AuditSendChannel) => {
    setBusy(channel);
    setResult(null);
    setCopied(null);
    const answer = await sendAuditTo(target, audit, channel, teammate, options === "loading" ? null : options);
    setBusy(null);
    setResult(answer);
    if (answer.ok) {
      if (channel === "whatsapp") {
        try {
          await navigator.clipboard.writeText(answer.body);
          setCopied(answer.body);
        } catch {
          setCopied(null);
        }
      }
      onSent();
    }
  };

  const o = options === "loading" ? null : options;
  return (
    <StaffDialog title={t(`Enviar la auditoría al ${personLabel.toLowerCase()}`, `Send Audit to ${personLabel}`)} onClose={onClose} testId="audit-send-dialog">
      {demo && (
        <DemoNote className="mb-3" testId="audit-demo-note">
          {t("No se envía nada. Aquí ves el correo y el mensaje de WhatsApp exactos que saldrían.", "Nothing is sent. Here you see the exact email and WhatsApp message that would go out.")}
        </DemoNote>
      )}
      <p className="text-[13.5px] leading-snug text-slate-600">
        {t(
          `Auditoría en ${audit.locale === "es" ? "español" : "inglés"}. Cada envío o copia crea un enlace privado que vence en 14 días. El anterior deja de funcionar.`,
          `Audit in ${audit.locale === "es" ? "Spanish" : "English"}. Sending or preparing a message creates a new private link that expires in 14 days. The previous link stops working.`,
        )}
      </p>
      {options === "loading" ? (
        <p className="mt-3 text-[14px] text-slate-500">{t("Revisando los canales…", "Checking the channels…")}</p>
      ) : !o ? (
        <p role="alert" className="mt-3 text-sm text-red-700">{t("No pudimos verificar los permisos. Cierra y vuelve a abrir para intentarlo de nuevo.", "Permissions could not be verified. Close and reopen to retry.")}</p>
      ) : (
        <div className="mt-3 space-y-3">
          <div className="card px-4 py-3">
            <p className="flex items-center gap-2 text-[14.5px] font-semibold text-slate-900">
              <Icon name="mail" size={17} className="text-slate-500" />
              {t("Correo", "Email")}
              {o?.emailMasked && <span className="font-normal text-slate-500">· {o.emailMasked}</span>}
            </p>
            {o && o.email !== "ready" ? (
              <p className="mt-1 text-[13px] leading-snug text-slate-600" data-testid="audit-email-why">
                {EMAIL_WHY[o.email]}
              </p>
            ) : (
              <p className="mt-1 text-[13px] leading-snug text-slate-600">{t("Aceptó que le escribamos por correo sobre su revisión. Sale desde el servidor, con el enlace para darse de baja.", "They agreed to email about their review. It goes from the server, with an unsubscribe link.")}</p>
            )}
            <button type="button" className={`${ROW_BUTTON} mt-2`} disabled={busy !== null || o?.email !== "ready"} onClick={() => void send("email")} data-testid="audit-send-email">
              {busy === "email" ? t("Enviando…", "Sending…") : demo ? t("Ver el correo", "Preview the email") : t("Enviar por correo", "Send by email")}
            </button>
          </div>
          <div className="card px-4 py-3">
            <p className="flex items-center gap-2 text-[14.5px] font-semibold text-slate-900">
              <Icon name="chat" size={17} className="text-slate-500" />
              WhatsApp
            </p>
            <p className="mt-1 text-[13px] leading-snug text-slate-600">
              {o.whatsapp !== "ready"
                ? WHATSAPP_WHY[o.whatsapp]
                : t("Verifica el destinatario. Comparte solo el enlace privado. Preparar el mensaje no confirma el envío.", "Verify the recipient. Share only the private link. Preparing a message does not confirm sending.")}
            </p>
            <button type="button" className={`${ROW_BUTTON} mt-2`} disabled={busy !== null || o?.whatsapp !== "ready"} onClick={() => void send("whatsapp")} data-testid="audit-send-whatsapp">
              {t("Copiar mensaje de WhatsApp", "Copy WhatsApp message")}
            </button>
          </div>
        </div>
      )}

      {result && !result.ok && (
        <p className="mt-3 text-[13px] font-medium text-red-700" role="alert">
          {FAIL[result.code] ?? t("No se pudo. Nada cambió.", "It didn't work. Nothing changed.")}
        </p>
      )}
      {result?.ok && (
        <div className="mt-4 rounded-[12px] bg-white px-4 py-3 ring-1 ring-slate-200" data-testid={`audit-preview-${result.channel}`}>
          <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">
            {result.channel === "email"
              ? result.sent
                ? t("Correo enviado", "Email sent")
                : t("El correo (demo: no se envió)", "The email (demo: not sent)")
              : copied
                ? t("Mensaje copiado", "Message copied")
                : t("El mensaje de WhatsApp", "The WhatsApp message")}
          </p>
          {result.subject && (
            <p className="mt-1 text-[14px] text-slate-900">
              <span className="text-slate-500">{t("Asunto", "Subject")}:</span> <span className="font-semibold" data-testid="audit-preview-subject">{result.subject}</span>
            </p>
          )}
          <textarea readOnly value={result.body} rows={result.channel === "email" ? 10 : 6} className="mt-2 w-full rounded-[10px] border border-slate-300 bg-slate-50 p-2 text-[13px] leading-snug" aria-label={t("El mensaje exacto", "The exact message")} onFocus={(e) => e.currentTarget.select()} data-testid="audit-preview-body" />
          <div className="mt-2 flex flex-wrap gap-2">
            {result.waHref && !demo && (
              <a href={result.waHref} target="_blank" rel="noopener noreferrer" className={GOLD_ROW_BUTTON} data-testid="audit-open-whatsapp">
                {t("Abrir WhatsApp", "Open WhatsApp")}
              </a>
            )}
            <button
              type="button"
              className={QUIET_BUTTON}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(result.link);
                  setCopied(result.link);
                } catch {
                  setCopied(null);
                }
              }}
              data-testid="audit-copy-link"
            >
              <Icon name="link" size={16} />
              {t("Copiar solo el enlace", "Copy the link only")}
            </button>
          </div>
          <p className="mt-2 break-all text-[12px] text-slate-500" data-testid="audit-share-link">
            {result.link}
          </p>
        </div>
      )}
    </StaffDialog>
  );
}
