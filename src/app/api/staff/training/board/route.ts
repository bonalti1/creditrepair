import { NextResponse } from "next/server";
import { reportError } from "@/lib/observability/errors";
import { requireCapability } from "@/lib/staff/access";
import type { BoardMember } from "@/lib/training/board";
import { SCENARIOS } from "@/lib/training/practice";
import { emptyProgress, sanitizeProgress } from "@/lib/training/progress";

// The owner's board in the learning center (migration 0047,
// docs/LEARNING-CENTER.md): every active teammate's progress. Administrators
// only (team.manage). Names, handles and roles come from the team list; the
// progress holds module and question ids and numbers, nothing about clients.
//
//   GET  →  { members: [{ name, handle, role, progress, updatedAt }] }

const SCENARIO_IDS = SCENARIOS.map((s) => s.id);

export async function GET() {
  const allowed = await requireCapability("team.manage");
  if (!allowed.ok) return allowed.response;
  try {
    const [team, saved] = await Promise.all([
      allowed.db.from("staff_members").select("user_id, display_name, handle, role").eq("active", true),
      allowed.db.from("staff_learning_progress").select("user_id, progress, updated_at"),
    ]);
    if (team.error) throw new Error(`staff_members: ${team.error.message}`);
    if (saved.error) throw new Error(`staff_learning_progress: ${saved.error.message}`);
    const byUser = new Map((saved.data ?? []).map((r) => [r.user_id as string, r]));
    const members: BoardMember[] = (team.data ?? []).map((m) => {
      const row = byUser.get(m.user_id as string);
      return {
        name: (m.display_name as string | null) || (m.handle as string),
        handle: m.handle as string,
        role: m.role as string,
        progress: row ? sanitizeProgress(row.progress, undefined, SCENARIO_IDS) : emptyProgress(),
        updatedAt: (row?.updated_at as string | undefined) ?? null,
      };
    });
    return NextResponse.json({ members }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    await reportError(error, { where: "api/staff/training/board", userId: allowed.member.userId });
    return NextResponse.json({ error: "Couldn't read the team's progress." }, { status: 500 });
  }
}
