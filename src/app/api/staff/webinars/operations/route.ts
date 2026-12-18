import { NextResponse } from "next/server";
import { z } from "zod";
import { reportError } from "@/lib/observability/errors";
import { readJsonBody } from "@/lib/security/body";
import { requireCapability } from "@/lib/staff/access";
import { loadWebinarDesk } from "@/lib/webinars/operations";

const headers = { "Cache-Control": "private, no-store" };
const schema = z.object({
  id: z.string().uuid(),
  action: z.enum(["claim", "release", "open", "sent", "skipped"]),
}).strict();

export async function GET() {
  const access = await requireCapability("leads.work");
  if (!access.ok) return access.response;
  try {
    return NextResponse.json(await loadWebinarDesk(access.db, new Date(), access.member.userId), { headers });
  } catch (error) {
    await reportError(error, { where: "api/staff/webinars/operations:get", userId: access.member.userId });
    return NextResponse.json({ error: "Unavailable" }, { status: 503, headers });
  }
}

export async function POST(req: Request) {
  const access = await requireCapability("leads.work");
  if (!access.ok) return access.response;
  const body = await readJsonBody(req, 2000);
  if (!body.ok) return NextResponse.json({ error: "Invalid request" }, { status: body.status });
  const parsed = schema.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  const { id, action } = parsed.data;
  try {
    const { data, error } = await access.db.rpc("webinar_task_action", {
      p_id: id, p_actor: access.member.userId, p_action: action, p_now: new Date().toISOString(),
    });
    if (error) throw new Error("Webinar action unavailable");
    if (!data) return NextResponse.json({ error: "Task unavailable" }, { status: 409, headers });
    return NextResponse.json(data, { headers });
  } catch (error) {
    await reportError(error, { where: "api/staff/webinars/operations:post", userId: access.member.userId });
    return NextResponse.json({ error: "Unavailable" }, { status: 503, headers });
  }
}
