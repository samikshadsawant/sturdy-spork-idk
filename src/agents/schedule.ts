import type { AgentInput, FreeSlot } from "../types.js";
import {
  createAgentIdentity,
  type SignedBody,
  type SignedReply
} from "../signing.js";

const identity = createAgentIdentity();
export const publicKey = identity.publicKey;

function toMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function runSchedule(input: AgentInput): FreeSlot {
  const timetable = input.timetable;
  if (!timetable) {
    throw new Error("Schedule requires a timetable.");
  }

  const now = toMinutes(timetable.currentTime);
  const slot = timetable.slots.find(
    (item) => item.status === "free" && toMinutes(item.end) > now
  );
  if (!slot) {
    throw new Error("No upcoming free slot was found.");
  }

  const start = Math.max(now, toMinutes(slot.start));
  const end = toMinutes(slot.end);
  const formatTime = (minutes: number) =>
    `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

  return {
    start: formatTime(start),
    end: slot.end,
    minutes: end - start
  };
}

export function runSignedSchedule(
  input: AgentInput,
  task: Pick<SignedBody<unknown>, "taskId" | "nonce">
): SignedReply<unknown> {
  return identity.signReply({ ...task, payload: runSchedule(input) });
}
