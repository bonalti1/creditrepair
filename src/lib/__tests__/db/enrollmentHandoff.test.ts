import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { convertProspect } from "../../staff/server";
import { startSignupCase, updateSignupCase } from "../../signup/server";
import { startHarness, type Harness } from "./pg";
import { addClient, addStaff, assign, signAgreement } from "./seed";

let h: Harness;
beforeAll(async () => { h = await startHarness(); });
afterAll(async () => { await h?.pg.close(); });

const owner = async (id: string) => (await h.sql<{ staff_user_id: string | null }>(
  "select staff_user_id from client_assignments where user_id = $1", [id],
))[0]?.staff_user_id ?? null;

const cancel = async (id: string) => h.sql(
  "update service_agreements set cancelled_at=now(), cancelled_within_window=true where user_id=$1 and cancelled_at is null", [id],
);

describe("signed client assignment and recovery", () => {
  it("respects opt-in, existing assignments and deliberate unassignment; rotates real specialists only", async () => {
    const admin = await addStaff(h, "admin", "owner");
    await addStaff(h, "sales", "sales");
    await h.sql("insert into staff_invitations(display_name,handle,role,email) values ('Pending','pending','specialist','test@example.com')");
    const disabled = await addStaff(h, "specialist", "disabled");
    await h.sql("update staff_members set active=false where user_id=$1", [disabled.userId]);

    const first = await addClient(h);
    const second = await addClient(h);
    const manual = await addClient(h);
    const inactive = await addClient(h);
    const noOwner = await addClient(h);
    await assign(h, manual, admin.userId, admin.userId);
    await h.sql("insert into client_assignments(user_id,staff_user_id,assigned_by,auto) values ($1,null,$2,false)", [noOwner, admin.userId]);
    for (const id of [first, manual, inactive, noOwner]) await signAgreement(h, id, { signedDaysAgo: 0 });
    await cancel(inactive);
    const one = await addStaff(h, "specialist", "one");
    const two = await addStaff(h, "specialist", "two");
    expect(await owner(first)).toBeNull();
    await h.sql("update team_settings set auto_assign=true");
    expect(await owner(first)).toBe(one.userId);
    expect(await owner(inactive)).toBeNull();
    expect(await owner(manual)).toBe(admin.userId);
    expect(await owner(noOwner)).toBeNull();
    expect(await owner(second)).toBeNull();
    await signAgreement(h, second, { signedDaysAgo: 0 });
    expect(await owner(second)).toBe(two.userId);
    expect((await h.as(two.userId).from("profiles").select("id").eq("id", second)).data).toEqual([{ id: second }]);
    expect((await h.as(one.userId).from("profiles").select("id").eq("id", second)).data).toEqual([]);
    await h.sql("select public.reconcile_signed_clients()");
    expect(await h.sql("select member from team_audit where client_id=$1 and kind='client_assigned'", [second])).toEqual([{ member: two.userId }]);
    expect(await h.sql("select * from charges")).toEqual([]);
    expect(await h.sql("select * from letters")).toEqual([]);

    await h.sql("update staff_members set active=false where user_id=$1", [one.userId]);
    expect(await owner(first)).toBe(two.userId);
    await h.sql("update staff_members set role='sales' where user_id=$1", [two.userId]);
    expect(await owner(first)).toBeNull();
    expect(await owner(second)).toBeNull();
    const awaiting = await addClient(h);
    await signAgreement(h, awaiting);
    expect(await owner(awaiting)).toBeNull();
    await h.sql("update staff_members set active=true where user_id=$1", [one.userId]);
    expect(await owner(first)).toBe(one.userId);
    expect(await owner(awaiting)).toBe(one.userId);
    expect(await owner(noOwner)).toBeNull();
    expect(await owner(inactive)).toBeNull();
    await signAgreement(h, inactive, { signedDaysAgo: 0 });
    expect(await owner(inactive)).toBe(one.userId);
  });

  it("moves the latest linked chat to done at signature, keeping original attribution and older case history", async () => {
    const id = await addClient(h, { phone: "+17135550678" });
    const first = await startSignupCase(h.service, { locale: "en", attribution: { utm: { campaign: "winter" } } });
    const newest = await startSignupCase(h.service, { locale: "es" });
    await updateSignupCase(h.service, { ...first, step: "info" }, id);
    await updateSignupCase(h.service, { ...newest, step: "identity" }, id);
    // A browser reporting completion cannot substitute for a signature.
    expect(await updateSignupCase(h.service, { ...newest, step: "done" }, id))
      .toMatchObject({ ok: true, signup: { step: "identity" } });
    expect(await h.sql("select first_touch,signup_case_ref from leads where client_user_id=$1", [id])).toEqual([
      { first_touch: { caseRef: first.caseRef, utm: { campaign: "winter" } }, signup_case_ref: newest.caseRef },
    ]);
    await signAgreement(h, id, { signedDaysAgo: 0 });
    expect(await h.sql("select case_ref,step from signup_cases where user_id=$1 order by started_at", [id])).toEqual([
      { case_ref: first.caseRef, step: "info" }, { case_ref: newest.caseRef, step: "done" },
    ]);
    const [signed] = await h.sql("select signed_at from leads where client_user_id=$1", [id]);
    await cancel(id);
    await signAgreement(h, id, { signedDaysAgo: 0 });
    expect(await h.sql("select signed_at from leads where client_user_id=$1", [id])).toEqual([signed]);
    expect(await h.sql("select id from team_audit where client_id=$1 and kind='client_assigned'", [id])).toHaveLength(1);
  });

  it("supports invitations without prospects and never transfers a lead between accounts", async () => {
    const phone = "+17135550679";
    const invited = await addClient(h, { phone, referredBy: "sales" });
    await h.sql("update profiles set onboarded_at=now() where id=$1", [invited]);
    await signAgreement(h, invited, { signedDaysAgo: 0 });
    const [lead] = await h.sql("select * from leads where client_user_id=$1", [invited]);
    expect(lead).toMatchObject({ salesperson: "sales", first_touch: { channel: "onboarding" } });
    expect(lead!.signed_at).toBeTruthy();
    const other = await addClient(h, { phone: "+17135550680" });
    expect(await convertProspect(h.service, other, phone)).toBe(false);
    expect(await h.sql("select client_user_id from leads where phone_e164=$1", [phone])).toEqual([{ client_user_id: invited }]);
  });

  it("links existing WhatsApp leads without a prospect at phone verification", async () => {
    const phone = "+17135550681";
    const client = await addClient(h, { phone });
    await h.sql("insert into leads(phone_e164,source,salesperson) values($1,'whatsapp','sales')", [phone]);
    await convertProspect(h.service, client, phone);
    expect(await h.sql("select referred_by from profiles where id=$1", [client])).toEqual([{ referred_by: "sales" }]);
    expect(await h.sql("select source,signed_at from leads where client_user_id=$1", [client])).toEqual([{ source: "whatsapp", signed_at: null }]);
    expect(await owner(client)).toBeNull();
  });

  it("converts the current prospect once, ignoring unavailable owners and older losses on retries", async () => {
    const phone = "+17135550682";
    const client = await addClient(h, { phone });
    for (const lost of [true, false]) {
      await h.sql(`insert into prospects(first_name,last_name,phone_e164,state,goal,salesperson,assigned_to,lost_at,source)
        values ('Rosa','Martínez',$1,'TX','auto','sales',(select user_id from staff_members where handle='disabled'),
        case when $2 then now() else null end,'highlevel')`, [phone, lost]);
    }
    expect(await convertProspect(h.service, client, phone)).toBe(true);
    expect(await convertProspect(h.service, client, phone)).toBe(false);
    expect(await h.sql("select id from prospects where converted_user_id=$1", [client])).toHaveLength(1);
    expect(await owner(client)).toBeNull();
    await signAgreement(h, client);
    expect(await owner(client)).toBeTruthy();
  });

  it("keeps the linking function service-only and the readiness probe read-only", async () => {
    const args = { p_phone: null, p_user: null };
    expect((await h.service.rpc("link_verified_enrollment", args)).data).toBe(false);
    expect((await h.anon.rpc("link_verified_enrollment", args)).error).toBeTruthy();
    expect((await h.as(await addClient(h)).rpc("link_verified_enrollment", args)).error).toBeTruthy();
  });
});
