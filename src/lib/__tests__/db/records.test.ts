import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agreementVersionOf, disclosureHash, documentHash } from "../../agreement/documents";
import { makeSignedPacket, readSignedPacket } from "../../agreement/packet";
import { agreementFromRow } from "../../agreement/record";
import { resolveTerms } from "../../agreement/terms";
import { importReportForUser } from "../../domain/importReport";
import { loadMonitoringState } from "../../monitoring/subscription";
import { startHarness, type Harness } from "./pg";
import { addClient, ago, sampleReport } from "./seed";

let h: Harness;
beforeAll(async () => { h = await startHarness(); }, 60000);
afterAll(async () => { await h.pg.close(); });

describe("atomic report reconciliation", () => {
  it("rolls the pull and every item back if saving result evidence fails", async () => {
    const client = await addClient(h);
    const first = await importReportForUser(h.service, client, sampleReport(5, (raw) => {
      const entries = raw.bureaus.equifax!.tradelines;
      entries.push({ ...entries[1]!, creditor: "Additional test account" });
    }));
    const rows = () => h.sql("select fingerprint, status, last_seen_pull from public.report_items where user_id = $1 order by fingerprint", [client]);
    const before = await rows();
    await h.sql("alter table public.item_results add constraint fail_proof check (false) not valid");
    try {
      await expect(importReportForUser(h.service, client, sampleReport(1))).rejects.toThrow("complete record");
    } finally {
      await h.sql("alter table public.item_results drop constraint fail_proof");
    }
    expect(await rows()).toEqual(before);
    expect(await h.sql("select id, reconciled from public.report_pulls where user_id = $1", [client])).toEqual([{ id: first.pullId, reconciled: true }]);
    const retry = await importReportForUser(h.service, client, sampleReport(1));
    expect(retry.summary?.deletedCount).toBe(1);
    expect(await h.sql("select outcome from public.item_results where proof_pull_id = $1", [retry.pullId])).toEqual([{ outcome: "deleted" }]);
  });

  it("serializes competing refreshes against the same baseline and rejects replay", async () => {
    const client = await addClient(h);
    const raw = sampleReport(2);
    const results = await Promise.allSettled([1, 2].map(() => importReportForUser(h.service, client, raw)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await h.sql("select id from public.report_pulls where user_id = $1", [client])).toHaveLength(1);
    const stale = await h.service.rpc("apply_report_snapshot", {
      p_user: client, p_previous: null, p_snapshot: JSON.stringify({ pulledAt: ago(1), items: [{}] }),
    });
    expect(stale.error?.message).toContain("report_baseline_changed");
  });

  it("holds an older upload until its baseline can be reconciled", async () => {
    const client = await addClient(h);
    await h.sql("insert into public.report_pulls(user_id, source, pulled_at, raw) values ($1,'upload', now(), '{}'::jsonb)", [client]);
    expect((await loadMonitoringState(h.service, client)).active).toBe(false);
    await expect(importReportForUser(h.service, client, sampleReport(1))).rejects.toThrow("unverified_baseline");
    for (const reader of [h.anon, h.as(client)]) {
      const res = await reader.rpc("apply_report_snapshot", { p_user: client, p_previous: null, p_snapshot: "{}" });
      expect(res.error?.code).toBe("42501");
    }
  });
});

it("stores the signed packet inside immutable terms and preserves both languages through JSONB", async () => {
  const id = await addClient(h);
  const deadline = new Date(ago(1));
  const terms = { ...resolveTerms({}), companyLegalName: "Example Company", monthlyFee: "89.00" };
  const version = agreementVersionOf(terms);
  const packet = makeSignedPacket(terms, "en", "es", deadline);
  const { error } = await h.service.from("service_agreements").insert({
    user_id: id, document_version: version, disclosure_acknowledged_at: ago(8), disclosure_locale: "es",
    disclosure_hash: disclosureHash(version, "es", terms), signer_name: "Test Client", signed_at: ago(7),
    locale: "en", document_hash: documentHash(version, "en", terms), cancellation_deadline: deadline.toISOString(),
    terms: { ...terms, signedPacket: packet },
  });
  expect(error).toBeNull();
  const { data } = await h.as(id).from("service_agreements").select("*").eq("user_id", id).single();
  expect(readSignedPacket(agreementFromRow(data!, true))?.checksum).toEqual(packet.checksum);
  expect((await h.service.from("service_agreements").update({ terms }).eq("user_id", id)).error).toBeTruthy();
});
