"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { makeSignedPacket } from "../agreement/packet";
import { useDiyOffered } from "@/components/service/DiyOfferProvider";
import { offerableOption } from "../service/diyLaunch";
import { isDemoMode } from "../supabase/config";
import { cancellationDeadline } from "../agreement/businessDays";
import { agreementVersionFor, disclosureHash, documentHash, type AgreementLocale } from "../agreement/documents";
import { canCancelWithoutPenalty } from "../agreement/gate";
import { agreementReadiness, type AgreementMode } from "../agreement/readiness";
import { agreementDocumentsFor, type StateDocumentsStatus } from "../agreement/stateDocuments";
import { EMPTY_AGREEMENT, normalizeAgreement, type AgreementState } from "../agreement/record";
import { resolveTerms, withOption, withPlan } from "../agreement/terms";
import { readStoredOption, writeStoredOption } from "../service/optionLocal";
import { optionOfTerms, parseServiceOption, type ServiceOption } from "../service/options";
import { demoOfferedPlan } from "../billing/planData";
import { readPlanSnapshot, type PlanSnapshot } from "../billing/plans";
import { readStoredAgreement, writeStoredAgreement } from "./agreementLocal";

// The client's agreement, shared by the /acuerdo screens, Home and "Más".
// Signed in: the server's record (service_agreements via /api/agreement,
// RLS-scoped) is the source of truth, every change goes through the server,
// and the server decides the times and the deadline. Signed out / demo: this
// device's storage only, for demonstration.
// Same shape as the review store in flagsStore.ts.

export type AgreementActionResult =
  | { ok: true }
  | {
      ok: false;
      /** A code the screen can turn into a sentence: the server's, or "network". */
      code: string;
    };

interface ServerStatus {
  authenticated: boolean;
  agreement: unknown;
  profileName?: string | null;
  readiness?: { mode: AgreementMode; canSign: boolean; version: string; stateDocuments?: { state: string; status: StateDocumentsStatus } };
  /** The plan the client would sign (billing/plans.ts), or null when the catalogue has none. */
  plan?: unknown;
  /** The option whose agreement is shown (migration 0042). */
  option?: unknown;
  /** They chose the other option after signing: its agreement waits for their signature. */
  switchPending?: boolean;
}

async function post(path: string, body: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, data };
}

function readDemoState(): string | null {
  try {
    return window.localStorage.getItem("bonalti.state");
  } catch {
    return null;
  }
}

export function useAgreement(copy = false) {
  const offered = useDiyOffered();
  const [unavailable, setUnavailable] = useState(false);
  const [agreement, setAgreement] = useState<AgreementState | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  /** The name on the account, when signed in and the profile has one. */
  const [profileName, setProfileName] = useState<string | null>(null);
  /** Whether a signature can be taken: the server's answer when signed in, this build's otherwise. */
  const [mode, setMode] = useState<AgreementMode>(() => agreementReadiness().mode);
  /** The client's state and whether the agreement has its documents (agreement/stateDocuments.ts). */
  const [stateDocuments, setStateDocuments] = useState<{ state: string; status: StateDocumentsStatus }>(() => agreementDocumentsFor(null));
  /** The plan the client is offered: the server's answer when signed in, the demo catalogue's default otherwise. */
  const [plan, setPlan] = useState<PlanSnapshot | null>(null);
  const planRef = useRef<PlanSnapshot | null>(null);
  /** The option whose agreement is shown and signed: Credalti Complete or Credalti DIY. */
  const [option, setOption] = useState<ServiceOption>("full_service");
  const optionRef = useRef<ServiceOption>("full_service");
  /** During a switch: the agreement still in force, for the other option. */
  const [previous, setPrevious] = useState<AgreementState | null>(null);
  const synced = useRef(false);

  const store = useCallback((next: AgreementState | null) => {
    setAgreement(next);
    if (isDemoMode() && !synced.current) writeStoredAgreement(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const local = isDemoMode() ? readStoredAgreement() : null;
    fetch(copy ? "/api/agreement?copy=1" : "/api/agreement", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: ServerStatus | null) => {
        if (cancelled) return;
        if (data?.authenticated) {
          synced.current = true;
          setSignedIn(true);
          setProfileName(data.profileName ?? null);
          if (data.readiness) setMode(data.readiness.mode);
          if (data.readiness?.stateDocuments) setStateDocuments(data.readiness.stateDocuments);
          planRef.current = readPlanSnapshot(data.plan);
          setPlan(planRef.current);
          optionRef.current = parseServiceOption(data.option) ?? "full_service";
          setOption(optionRef.current);
          const record = normalizeAgreement(data.agreement);
          // A switch not yet acknowledged: the signed agreement (other option) is the previous one; the new flow starts.
          if (!copy && data.switchPending && record?.signedAt && !record.cancelledAt) {
            setPrevious(record);
            store(null);
          } else {
            store(record);
          }
        } else if (!isDemoMode()) {
          setUnavailable(true);
          setMode("blocked");
        } else {
          const stored = readStoredOption();
          optionRef.current = offerableOption(stored.chosen ?? stored.signed ?? "full_service", offered, stored.signed);
          setOption(optionRef.current);
          planRef.current = demoOfferedPlan(optionRef.current);
          setPlan(planRef.current);
          if (!copy && local?.signedAt && !local.cancelledAt && optionOfTerms(local.terms) !== optionRef.current) {
            setPrevious(local);
            setAgreement(null);
          } else {
            setAgreement(local);
          }
          // The demo: the state chosen in onboarding, on this device.
          const state = readDemoState();
          setStateDocuments(agreementDocumentsFor(state));
          setMode(agreementReadiness({ state }).mode);
        }
      })
      .catch(() => {
        if (cancelled) return;
        if (!isDemoMode()) {
          setUnavailable(true);
          setMode("blocked");
          return;
        }
        const stored = readStoredOption();
        optionRef.current = offerableOption(stored.chosen ?? stored.signed ?? "full_service", offered, stored.signed);
        setOption(optionRef.current);
        planRef.current = demoOfferedPlan(optionRef.current);
        setPlan(planRef.current);
        setAgreement(local);
      })
      .finally(() => {
        if (!cancelled) setHydrated(true);
      });
    return () => {
      cancelled = true;
    };
  }, [store, copy, offered]);

  /** Take the server's answer: the record it returns, or the reason it refused. */
  const fromServer = useCallback(
    (response: { status: number; data: Record<string, unknown> }): AgreementActionResult => {
      const record = normalizeAgreement(response.data.agreement);
      if (record) store(record);
      if (response.status >= 200 && response.status < 300) return { ok: true };
      const code = typeof response.data.code === "string" ? response.data.code : `http_${response.status}`;
      if (code === "agreement_not_ready") setMode("blocked");
      return { ok: false, code };
    },
    [store],
  );

  /** Step 1: "I received it and read it", with consent to electronic records. */
  const acknowledge = useCallback(
    async (locale: AgreementLocale): Promise<AgreementActionResult> => {
      const terms = withOption(withPlan(resolveTerms(), planRef.current), optionRef.current);
      const AGREEMENT_VERSION = agreementVersionFor(optionRef.current);
      if (synced.current) {
        try {
          return fromServer(
            await post("/api/agreement/acknowledge", {
              version: AGREEMENT_VERSION,
              locale,
              disclosureHash: disclosureHash(AGREEMENT_VERSION, locale, terms),
              esignConsent: true,
            }),
          );
        } catch {
          return { ok: false, code: "network" };
        }
      }
      if (!isDemoMode()) return { ok: false, code: "network" };
      store({ ...EMPTY_AGREEMENT, disclosureAcknowledgedAt: new Date().toISOString(), version: AGREEMENT_VERSION, locale });
      return { ok: true };
    },
    [fromServer, store],
  );

  /** Step 2: the typed signature. */
  const sign = useCallback(
    async (fullName: string, locale: AgreementLocale): Promise<AgreementActionResult> => {
      const terms = withOption(withPlan(resolveTerms(), planRef.current), optionRef.current);
      const AGREEMENT_VERSION = agreementVersionFor(optionRef.current);
      const hash = documentHash(AGREEMENT_VERSION, locale, terms);
      if (synced.current) {
        try {
          return fromServer(
            await post("/api/agreement/sign", {
              fullName,
              version: AGREEMENT_VERSION,
              locale,
              documentHash: hash,
              consents: { contract: true, authorization: true, esign: true },
            }),
          );
        } catch {
          return { ok: false, code: "network" };
        }
      }
      // Demo: the same record the server would write, kept on this device only.
      if (!isDemoMode()) return { ok: false, code: "network" };
      const current = readStoredAgreement();
      if (!current?.disclosureAcknowledgedAt || current.cancelledAt) return { ok: false, code: "disclosure_not_acknowledged" };
      const now = new Date();
      store({
        ...current,
        signedAt: now.toISOString(),
        cancellationDeadline: cancellationDeadline(now).toISOString(),
        version: AGREEMENT_VERSION,
        locale,
        signerName: fullName.replace(/\s+/g, " ").trim(),
        documentHash: hash,
        terms: { ...terms, signedPacket: makeSignedPacket(terms, locale, current.locale ?? locale, cancellationDeadline(now)) },
      });
      // The demo: the option is now the one signed; a switch replaces the previous agreement on this device.
      writeStoredOption({ chosen: optionRef.current, signed: optionRef.current });
      setPrevious(null);
      return { ok: true };
    },
    [fromServer, store],
  );

  /**
   * Cancel. Inside the window it is a cancellation, at once and without
   * conditions; after it, a request to end the service that the team handles.
   */
  const cancel = useCallback(
    async (reason?: string): Promise<AgreementActionResult> => {
      if (synced.current) {
        try {
          return fromServer(await post("/api/agreement/cancel", { reason: reason?.trim() || undefined }));
        } catch {
          return { ok: false, code: "network" };
        }
      }
      if (!isDemoMode()) return { ok: false, code: "network" };
      const current = readStoredAgreement();
      if (!current?.signedAt) return { ok: false, code: "not_signed" };
      if (current.cancelledAt) return { ok: true };
      const now = new Date();
      const note = reason?.trim() || null;
      store(
        canCancelWithoutPenalty(current, now)
          ? { ...current, cancelledAt: now.toISOString(), cancelledWithinWindow: true, cancellationReason: note }
          : { ...current, serviceEndRequestedAt: current.serviceEndRequestedAt ?? now.toISOString(), serviceEndReason: current.serviceEndReason ?? note },
      );
      return { ok: true };
    },
    [fromServer, store],
  );

  /** Demo only: forget the record on this device, to show the flow again. */
  const resetDemo = useCallback(() => {
    if (!synced.current) store(null);
  }, [store, copy]);

  return { agreement, unavailable, hydrated, signedIn, profileName, mode, plan, stateDocuments, acknowledge, sign, cancel, resetDemo, option, previous };
}
