import { describe, expect, it } from "vitest";
import { agreementVersionOf, disclosureHash, documentHash, documentText } from "../agreement/documents";
import { makeSignedPacket, readSignedPacket } from "../agreement/packet";
import { agreementFromRow, normalizeAgreement } from "../agreement/record";
import { resolveTerms } from "../agreement/terms";

const terms = { ...resolveTerms({}), companyLegalName: "Sample Company" };
const version = agreementVersionOf(terms);
const deadline = new Date("2026-06-18T04:59:59.999Z");
const packet = makeSignedPacket(terms, "en", "es", deadline);
const row = {
  terms: { ...terms, signedPacket: packet }, locale: "en", disclosure_locale: "es", document_version: version,
  document_hash: documentHash(version, "en", terms), disclosure_hash: disclosureHash(version, "es", terms),
  disclosure_acknowledged_at: "2026-06-12T15:00:00Z", signed_at: "2026-06-12T16:00:00Z", cancellation_deadline: deadline.toISOString(),
};

describe("client agreement copies", () => {
  it("keeps both languages and the filled notice through serialization, cancellation and later edits", () => {
    const state = normalizeAgreement(JSON.parse(JSON.stringify(agreementFromRow({ ...row, cancelled_at: row.signed_at }, true))))!;
    state.terms!.companyLegalName = "Subsequent Company";
    const archived = readSignedPacket(state)!;
    expect(archived.documents).toHaveLength(6);
    expect(archived.documents[2].title).toMatch(/electr/i);
    expect(archived.disclosureLocale).toBe("es");
    expect(documentText(archived.documents[3])).toContain("Sample Company");
    expect(documentText(archived.documents[5])).toContain("2026");
    expect(agreementFromRow(row).terms).not.toHaveProperty("signedPacket");
  });
  it("refuses incorrect metadata or damaged text, even when the current text would match", () => {
    const original = agreementFromRow(row, true);
    for (const patch of [{ version: "other" }, { locale: "es" as const }, { documentHash: "mismatch" }, { cancellationDeadline: row.signed_at }]) {
      expect(readSignedPacket({ ...original, ...patch })).toBeNull();
    }
    const changed = structuredClone(original);
    changed.terms!.signedPacket!.documents[2].blocks[0].text = "replacement";
    expect(readSignedPacket(changed)).toBeNull();
  });
  it("only reconstructs legacy documents with matching version, disclosure and signature hashes", () => {
    const old = agreementFromRow({ ...row, terms }, true);
    expect(readSignedPacket(old)?.checksum).toBe(packet.checksum);
    expect(readSignedPacket({ ...old, disclosureHash: "older" })).toBeNull();
    expect(readSignedPacket({ ...old, terms: { ...terms, companyLegalName: "Other" } })).toBeNull();
  });
});
