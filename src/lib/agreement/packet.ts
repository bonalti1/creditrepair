import {
  agreementDocuments, agreementVersionOf, CONTRACT_STEP, DISCLOSURE_STEP, disclosureHash, documentHash, documentText,
  type AgreementDocument, type AgreementLocale,
} from "./documents";
import type { AgreementState } from "./record";
import { sha256Hex } from "./sha256";
import type { ResolvedTerms } from "./terms";

// Kept in the existing immutable terms snapshot, in the transaction that signs.
// Do not hash serialized objects. PostgreSQL JSONB can reorder object fields.
export interface SignedPacket {
  version: string;
  locale: AgreementLocale;
  disclosureLocale: AgreementLocale;
  deadline: string;
  documentHash: string;
  documents: AgreementDocument[];
  checksum: string;
}

function checksum(p: Omit<SignedPacket, "checksum">): string {
  return sha256Hex(JSON.stringify([
    p.version, p.locale, p.disclosureLocale, p.deadline, p.documentHash,
    ...p.documents.map((d) => [d.key, documentText(d)]),
  ]));
}

export function makeSignedPacket(terms: ResolvedTerms, locale: AgreementLocale, disclosureLocale: AgreementLocale, deadline: Date): SignedPacket {
  const version = agreementVersionOf(terms);
  const full = agreementDocuments(locale, terms, { deadline });
  const disclosures = disclosureLocale === locale ? full : agreementDocuments(disclosureLocale, terms);
  const packet = {
    version, locale, disclosureLocale, deadline: deadline.toISOString(), documentHash: documentHash(version, locale, terms),
    documents: [
      ...disclosures.filter((d) => DISCLOSURE_STEP.includes(d.key)),
      ...full.filter((d) => CONTRACT_STEP.includes(d.key)),
    ].map((doc) => ({
      ...doc,
      // Template helpers on the statute constants cannot be serialized.
      statutes: doc.statutes.map(({ citation, verified, checkedOn, compareWith, note }) => ({ citation, verified, checkedOn, compareWith, note })),
    })),
  };
  return { ...packet, checksum: checksum(packet) };
}

/** Never substitute current wording for an unverified historical copy. */
export function readSignedPacket(record: AgreementState): SignedPacket | null {
  const { terms, signedAt, locale, version, cancellationDeadline, documentHash: hash } = record;
  if (!signedAt || !terms || !locale || !version || !cancellationDeadline || !hash) return null;
  try {
    const packet = terms.signedPacket;
    if (packet !== undefined) {
      const keys = [...DISCLOSURE_STEP, ...CONTRACT_STEP];
      if (packet.version !== version || packet.locale !== locale || packet.deadline !== cancellationDeadline ||
          packet.documentHash !== hash || (record.disclosureLocale && packet.disclosureLocale !== record.disclosureLocale) ||
          packet.documents.length !== keys.length || !keys.every((key, i) => packet.documents[i].key === key) ||
          packet.checksum !== checksum(packet)) return null;
      return packet;
    }
    // Prior signatures have only the hashes and the original business terms.
    const first = record.disclosureLocale ?? locale;
    if (version !== agreementVersionOf(terms) || hash !== documentHash(version, locale, terms) ||
        (record.disclosureHash && record.disclosureHash !== disclosureHash(version, first, terms))) return null;
    return makeSignedPacket(terms, locale, first, new Date(cancellationDeadline));
  } catch {
    return null;
  }
}
