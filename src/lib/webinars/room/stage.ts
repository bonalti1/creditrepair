import { permissionsFor, type RoomPermissions, type RoomRole } from "./roles";

// The stage (docs/WEBINAR-PLAN.md, step 2): an attendee raises a hand, a host
// brings them on stage (camera and mic for that moment, after the "general
// questions only" notice), and takes them back to the audience. Only a host
// or cohost can move someone; every move is an audit row. Pure: the server
// applies `permissionChange` to the video room and stores `audit`.

export const MAX_GUESTS_ON_STAGE = 3;

export interface StageState {
  /** Raised hands, oldest first (person ids). */
  hands: string[];
  /** Attendees on stage now (person ids). */
  onStage: string[];
}

export const EMPTY_STAGE: StageState = { hands: [], onStage: [] };

export type StageAction =
  | { type: "raise"; personId: string }
  | { type: "lower"; personId: string }
  | { type: "bring"; personId: string }
  | { type: "back"; personId: string }
  | { type: "mute"; personId: string };

export interface StageActor {
  id: string;
  role: RoomRole;
}

export interface StageAudit {
  actorId: string;
  action: StageAction["type"];
  personId: string;
  at: string;
}

export interface PermissionChange {
  personId: string;
  permissions: RoomPermissions;
  /** Turn their mic off now (mute, or going back to the audience). */
  muteNow: boolean;
}

export type StageRefusal = "not_allowed" | "not_in_room" | "stage_full" | "not_on_stage" | "already_on_stage";

export type StageResult =
  | { ok: true; state: StageState; audit: StageAudit; permissionChange: PermissionChange | null }
  | { ok: false; why: StageRefusal };

const staff = (role: RoomRole) => role === "host" || role === "cohost";

export function applyStage(state: StageState, action: StageAction, actor: StageActor, present: ReadonlySet<string>, now: Date): StageResult {
  const audit: StageAudit = { actorId: actor.id, action: action.type, personId: action.personId, at: now.toISOString() };
  const p = action.personId;
  const without = (list: string[]) => list.filter((x) => x !== p);
  switch (action.type) {
    case "raise":
      // Only the person themself raises their own hand.
      if (actor.id !== p) return { ok: false, why: "not_allowed" };
      if (!present.has(p)) return { ok: false, why: "not_in_room" };
      if (state.onStage.includes(p)) return { ok: false, why: "already_on_stage" };
      return { ok: true, state: { ...state, hands: state.hands.includes(p) ? state.hands : [...state.hands, p] }, audit, permissionChange: null };
    case "lower":
      if (actor.id !== p && !staff(actor.role)) return { ok: false, why: "not_allowed" };
      return { ok: true, state: { ...state, hands: without(state.hands) }, audit, permissionChange: null };
    case "bring":
      if (!staff(actor.role)) return { ok: false, why: "not_allowed" };
      if (!present.has(p)) return { ok: false, why: "not_in_room" };
      if (state.onStage.includes(p)) return { ok: false, why: "already_on_stage" };
      if (state.onStage.length >= MAX_GUESTS_ON_STAGE) return { ok: false, why: "stage_full" };
      return {
        ok: true,
        state: { hands: without(state.hands), onStage: [...state.onStage, p] },
        audit,
        permissionChange: { personId: p, permissions: permissionsFor("guest"), muteNow: false },
      };
    case "back":
      // A guest may leave the stage themself; otherwise only staff.
      if (actor.id !== p && !staff(actor.role)) return { ok: false, why: "not_allowed" };
      if (!state.onStage.includes(p)) return { ok: false, why: "not_on_stage" };
      return {
        ok: true,
        state: { ...state, onStage: without(state.onStage) },
        audit,
        permissionChange: { personId: p, permissions: permissionsFor("attendee"), muteNow: true },
      };
    case "mute":
      if (!staff(actor.role)) return { ok: false, why: "not_allowed" };
      if (!state.onStage.includes(p)) return { ok: false, why: "not_on_stage" };
      return { ok: true, state, audit, permissionChange: { personId: p, permissions: permissionsFor("guest"), muteNow: true } };
  }
}

/** Someone left the room: their hand comes down and they leave the stage (no audit: nobody chose it). */
export function personLeft(state: StageState, personId: string): StageState {
  return { hands: state.hands.filter((x) => x !== personId), onStage: state.onStage.filter((x) => x !== personId) };
}
