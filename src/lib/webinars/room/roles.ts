import { shortName } from "../register";

// Who is who in a Credalti Live class room (docs/WEBINAR-PLAN.md, step 2), and
// what each one's video-room pass allows. Pure: the server mints the real
// pass from these properties with the video provider's REST API (Daily
// meeting tokens), short-lived and per person. Nothing personal goes into it:
// the name shown is a first name and an initial, and no phone, email or
// credit detail is ever a property.
//
//   host      webinars.manage: presents, brings people on stage and back,
//             mutes a guest, shows the next-step card
//   cohost    webinars.view: moderates questions and the chat, may present
//   attendee  a registrant: watches with camera and mic OFF, cannot turn them on
//   guest     an attendee a host brought on stage: camera and mic for that
//             moment only (stage.ts gives and takes the permission)

export type RoomRole = "host" | "cohost" | "attendee" | "guest";

/** What a teammate may do in the room, from their staff permissions. */
export function staffRoomRole(can: (permission: "webinars.manage" | "webinars.view") => boolean): RoomRole | null {
  if (can("webinars.manage")) return "host";
  if (can("webinars.view")) return "cohost";
  return null;
}

/** The kinds of media a participant may send, as the video provider names them. */
export type SendKind = "video" | "audio" | "screenVideo" | "screenAudio";

export interface RoomPermissions {
  /** false: may send nothing at all. */
  canSend: false | SendKind[];
  /** "participants": may change other people's permissions (stage, mute, remove). */
  canAdmin: false | ["participants"];
  /** Counted as present (attendees are, so attendance can be read from the room). */
  hasPresence: true;
}

export function permissionsFor(role: RoomRole): RoomPermissions {
  switch (role) {
    case "host":
      return { canSend: ["video", "audio", "screenVideo", "screenAudio"], canAdmin: ["participants"], hasPresence: true };
    case "cohost":
      return { canSend: ["video", "audio", "screenVideo", "screenAudio"], canAdmin: ["participants"], hasPresence: true };
    case "guest":
      return { canSend: ["video", "audio"], canAdmin: false, hasPresence: true };
    case "attendee":
      return { canSend: false, canAdmin: false, hasPresence: true };
  }
}

export function canPublish(permissions: RoomPermissions, kind: SendKind): boolean {
  return permissions.canSend !== false && permissions.canSend.includes(kind);
}

export function canChangeOthers(permissions: RoomPermissions): boolean {
  return permissions.canAdmin !== false && permissions.canAdmin.includes("participants");
}

/** How long a pass lasts: until 30 minutes after the class ends, never more than 6 hours from now. */
export const PASS_GRACE_MINUTES = 30;
const MAX_PASS_SECONDS = 6 * 3600;

export interface PassInput {
  role: RoomRole;
  roomName: string;
  /** The registration or staff id: the room knows people by this, never by a phone or email. */
  personId: string;
  firstName: string;
  lastName: string | null;
  classEndsAt: string;
  now: Date;
}

/** The properties of a meeting token, in the provider's field names (Daily: POST /meeting-tokens). */
export interface MeetingTokenProperties {
  room_name: string;
  user_id: string;
  user_name: string;
  exp: number;
  is_owner: boolean;
  start_video_off: boolean;
  start_audio_off: boolean;
  permissions: RoomPermissions;
}

export function meetingTokenProperties(input: PassInput): MeetingTokenProperties {
  const nowS = Math.floor(input.now.getTime() / 1000);
  const endS = Math.floor(Date.parse(input.classEndsAt) / 1000) + PASS_GRACE_MINUTES * 60;
  const exp = Math.min(Math.max(endS, nowS + 60), nowS + MAX_PASS_SECONDS);
  const staff = input.role === "host" || input.role === "cohost";
  return {
    room_name: input.roomName,
    user_id: input.personId,
    user_name: shortName(input.firstName, input.lastName).slice(0, 40),
    exp,
    is_owner: input.role === "host",
    start_video_off: !staff,
    start_audio_off: !staff,
    permissions: permissionsFor(input.role),
  };
}

/** The room's name: from the class id only (no title, no date), so it says nothing about who is in it. */
export function roomNameFor(webinarId: string): string {
  return "credalti-" + webinarId.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 32);
}
