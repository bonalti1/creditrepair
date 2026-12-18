import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { IDENTITY_ACCEPT, identityProblem } from "@/components/IdentityNotice";
import { checkUpload } from "@/lib/intake/files";
import { CONSENT_TEXT, LIVE_COPY } from "@/lib/live/copy";
import { resetRateLimits } from "@/lib/security/rateLimit";
import { submitWaitlist } from "@/lib/signup/waitlist";
import { POST as waitlist } from "@/app/api/waitlist/route";
import { POST as uploadId, GET as documents } from "@/app/api/intake/document/route";

const mocks = vi.hoisted(() => ({
  admin: vi.fn(), demo: vi.fn(), session: vi.fn(),
}));
vi.mock("@/lib/supabase/admin", () => ({ getAdminClient: mocks.admin }));
vi.mock("@/lib/supabase/config", () => ({ isDemoMode: mocks.demo }));
vi.mock("@/lib/supabase/server", () => ({ getSessionUser: mocks.session }));

beforeEach(() => {
  vi.resetAllMocks();
  resetRateLimits();
});

describe("identity images and report PDFs", () => {
  const pdf = new TextEncoder().encode("%PDF-1.7");
  it("rejects identity PDFs before transfer and before storage, even renamed to jpg", async () => {
    expect(IDENTITY_ACCEPT).toBe("image/jpeg,image/png");
    const file = new Blob([pdf], { type: "image/jpeg" });
    expect(await identityProblem(file, false)).toContain("JPG or PNG");
    expect(await identityProblem(file, true)).toContain("JPG o PNG");
    expect(checkUpload("identity", pdf)).toMatchObject({ ok: false, status: 415 });
    expect(checkUpload("credit_report", pdf)).toMatchObject({ ok: true, kind: "pdf" });
    expect(checkUpload("bureau_letter", pdf)).toMatchObject({ ok: true, kind: "pdf" });
    const form = new FormData();
    form.set("file", file, "id.jpg");
    form.set("kind", "government_id");
    const response = await uploadId(new Request("https://example.test", { method: "POST", body: form }));
    expect(response.status).toBe(415);
    expect(mocks.admin).not.toHaveBeenCalled();
  });
  it("accepts image headers in both upload paths and rejects oversized files", async () => {
    for (const bytes of [new Uint8Array([255, 216, 255]), new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])]) {
      expect(checkUpload("identity", bytes).ok).toBe(true);
      expect(await identityProblem(new Blob([bytes]), false)).toBeNull();
    }
    expect(await identityProblem(new Blob([new Uint8Array(10 * 1_048_576 + 1)]), false)).toContain("10 MB");
  });
  it("prompts for replacement when an older PDF is still on file", async () => {
    mocks.session.mockResolvedValue({ id: "example" });
    const checks = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: () => ({ data: [] }) };
    const docs = { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), in: () => ({ data: [{ kind: "government_id", storage_path: "example/old.pdf" }] }) };
    mocks.admin.mockReturnValue({ from: (table: string) => table === "intake_documents" ? checks : docs });
    const body = await (await documents()).json();
    expect(body.checks).toMatchObject([{ kind: "government_id", status: "needs_person", replaceImage: true }]);
    expect(JSON.stringify(body)).not.toContain("example/old.pdf");
  });
});

describe("waitlist confirmation", () => {
  const input = { state: "CA", email: " case@example.test ", locale: "en" as const };
  const send = (body: unknown, status = 200) => async () => Response.json(body, { status });
  it("shows success only after explicit confirmation and allows a retry", async () => {
    expect(await submitWaitlist(input, send({ ok: true }))).toBe("retry");
    expect(await submitWaitlist(input, send({ ok: false, stored: false }))).toBe("retry");
    expect(await submitWaitlist(input, send({ ok: true, stored: true }, 500))).toBe("retry");
    expect(await submitWaitlist(input, async () => new Response("bad gateway"))).toBe("retry");
    expect(await submitWaitlist(input, async () => { throw new Error("offline"); })).toBe("retry");
    expect(await submitWaitlist(input, send({}, 400))).toBe("invalid");
    expect(await submitWaitlist(input, send({}, 429))).toBe("busy");
    expect(await submitWaitlist(input, send({}, 503))).toBe("unavailable");
    expect(await submitWaitlist(input, async (url, options) => {
      expect(url).toBe("/api/waitlist");
      expect(JSON.parse(String(options?.body))).toEqual({ ...input, email: input.email.trim() });
      return Response.json({ ok: true, stored: true });
    })).toBeNull();
  });
  it("keeps blocked states and invalid entries out and withholds internal errors", async () => {
    const post = (state: string) => waitlist(new Request("https://example.test", { method: "POST", body: JSON.stringify({ ...input, state }) }));
    expect((await post("GA")).status).toBe(400);
    expect((await post("ZZ")).status).toBe(400);
    expect((await post("CA")).status).toBe(503);
    const insert = vi.fn().mockResolvedValueOnce({ error: { message: "db error" } }).mockResolvedValueOnce({ error: null });
    mocks.admin.mockReturnValue({ from: () => ({ insert }) });
    const failure = await post("CA");
    expect(failure.status).toBe(500);
    expect(await failure.json()).toEqual({ ok: false, stored: false });
    expect(await (await post("ca")).json()).toEqual({ ok: true, stored: true });
    expect(insert).toHaveBeenLastCalledWith({ ...input, email: input.email.trim() });
  });
});

it("presents prices, privacy and a skip path before optional ID, and keeps reports off chat", () => {
  const code = readFileSync("src/components/signup/SignupChat.tsx", "utf8");
  const identity = code.slice(code.indexOf('case "identity":'), code.indexOf('case "option":'));
  for (const marker of ["offeredPlans", "monitoringTerms", "/privacidad", "identity-later", "planList.length > 0"]) {
    expect(identity).toContain(marker);
    expect(identity.indexOf(marker)).toBeLessThan(identity.indexOf("<IdentityDocs />"));
  }
  expect(LIVE_COPY.en.report.laterNote).toContain("Never send documents");
  expect(LIVE_COPY.es.report.laterNote).toContain("Nunca envíes documentos");
  for (const l of ["en", "es"] as const) expect(CONSENT_TEXT[l].report).toMatch(/Anthropic.*PDF/);
});
