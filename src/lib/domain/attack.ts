import { ALL_BUREAU_KEYS, PRIMARY_BUREAUS } from "./bureaus";
import type {
  AttackPlan,
  Bureau,
  EscalationStage,
  ItemCategory,
  ItemFlag,
  PlannedLetter,
  ReportItem,
} from "./types";

// Attack engine (spec §4.2) — round-based. When each next round is due comes
// from the evidence (certified delivery or mailing date), not a fixed count:
// src/lib/rounds/timing.ts (nextRoundDue).
//   Attack 1: personal-info cleanup letters to all 3 bureaus.
//   Attack 2+: separate letters per category (accounts / inquiries / public records)
//              per bureau. File disclosures need a separate client request.
//   Follow-ups need evidence per item. A mailed letter alone cannot establish a response.
//
// Legally load-bearing invariant: only items the CLIENT flagged AND attested as
// "inaccurate, unverifiable, or outdated" may appear in any letter, whoever
// prepares and mails it. The plan builder enforces it here and the approval
// route enforces it again server-side.

export interface ItemHistory {
  [fingerprint: string]: EscalationStage | undefined;
}

/** Facts available for this item only. The automatic workflow never authorizes a
 * direct dispute or a collector request by counting prior rounds. */
export interface FollowUpEvidence {
  verified?: boolean;
  directDisputeAuthorized?: boolean;
  collectorNotice?: { receivedAt: string; requestedAt: string };
}

export function nextStageFor(fingerprint: string, history: ItemHistory, evidence?: FollowUpEvidence): EscalationStage | null {
  switch (history[fingerprint]) {
    case undefined: return "dispute";
    case "dispute": return evidence?.verified ? "mov" : null;
    case "mov": return evidence?.directDisputeAuthorized ? "furnisher_direct" : null;
    case "furnisher_direct": return null;
  }
}

const CATEGORY_TEMPLATES: Record<ItemCategory, Record<EscalationStage, string>> = {
  tradeline: {
    dispute: "dispute_611_accounts",
    mov: "mov_request",
    furnisher_direct: "furnisher_direct",
  },
  inquiry: {
    dispute: "dispute_611_inquiries",
    mov: "mov_request",
    furnisher_direct: "furnisher_direct",
  },
  public_record: {
    dispute: "dispute_611_public_records",
    mov: "mov_request",
    furnisher_direct: "furnisher_direct",
  },
  personal_info: {
    dispute: "personal_info_cleanup",
    mov: "personal_info_cleanup",
    furnisher_direct: "personal_info_cleanup",
  },
};

export function buildAttackPlan(params: {
  roundNumber: number;
  items: ReportItem[];
  flags: ItemFlag[];
  history: ItemHistory;
  evidence?: ReadonlyMap<string, FollowUpEvidence>;
}): AttackPlan {
  const { roundNumber, items, flags, history } = params;
  const letters: PlannedLetter[] = [];

  const attestedFps = new Set(flags.filter((f) => f.attested && f.attestedAt).map((f) => f.fingerprint));
  const itemByFp = new Map(items.map((i) => [i.fingerprint, i]));

  if (roundNumber <= 1) {
    // Attack 1: personal-info cleanup to all three bureaus. Personal-info variants
    // still require attestation before inclusion.
    for (const bureau of ALL_BUREAU_KEYS) {
      const fps = items
        .filter(
          (i) => i.bureau === bureau && i.category === "personal_info" && attestedFps.has(i.fingerprint),
        )
        .map((i) => i.fingerprint);
      if (fps.length === 0) continue;
      letters.push({
        target: PRIMARY_BUREAUS[bureau],
        category: "personal_info",
        stage: "personal_info_cleanup",
        templateKey: "personal_info_cleanup",
        itemFingerprints: fps,
      });
    }
    return { roundNumber, letters };
  }

  // Attack 2+: group attested items by (bureau, category, stage).
  const groups = new Map<string, { bureau: Bureau; category: ItemCategory; stage: EscalationStage; fps: string[] }>();
  const furnisherLetters = new Map<string, PlannedLetter>();

  for (const fp of attestedFps) {
    const item = itemByFp.get(fp);
    if (!item || item.category === "personal_info") continue;
    const evidence = params.evidence?.get(fp);
    const stage = nextStageFor(fp, history, evidence);
    if (!stage) continue;

    if (stage === "furnisher_direct") {
      // Furnisher-direct letters go to the data furnisher, not the bureau.
      // Never repeat a verification request as a fallback for an unknown furnisher.
      if (item.furnisher) {
        const data = item.data as { accountType?: string; status?: string };
        const isCollection =
          /collection/i.test(data.accountType ?? "") || /collection/i.test(data.status ?? "");
        if (isCollection) {
          const notice = evidence?.collectorNotice;
          const days = notice ? (Date.parse(notice.requestedAt) - Date.parse(notice.receivedAt)) / 86_400_000 : NaN;
          if (!(days >= 0 && days < 30)) continue;
        }
        const templateKey = isCollection ? "debt_validation" : "furnisher_direct";
        const key = `${item.furnisher.name}|${templateKey}`;
        const existing = furnisherLetters.get(key);
        if (existing) existing.itemFingerprints.push(fp);
        else
          furnisherLetters.set(key, {
            target: {
              type: "furnisher",
              key: item.furnisher.name,
              name: item.furnisher.name,
              addressLines: item.furnisher.addressLines,
            },
            category: item.category,
            stage: "furnisher_direct",
            templateKey,
            itemFingerprints: [fp],
          });
      }
      continue;
    }
    const groupKey = `${item.bureau}|${item.category}|${stage}`;
    const group = groups.get(groupKey);
    if (group) group.fps.push(fp);
    else groups.set(groupKey, { bureau: item.bureau, category: item.category, stage, fps: [fp] });
  }

  for (const g of groups.values()) {
    letters.push({
      target: PRIMARY_BUREAUS[g.bureau],
      category: g.category,
      stage: g.stage,
      templateKey: CATEGORY_TEMPLATES[g.category][g.stage],
      itemFingerprints: g.fps,
    });
  }
  letters.push(...furnisherLetters.values());

  return { roundNumber, letters };
}
