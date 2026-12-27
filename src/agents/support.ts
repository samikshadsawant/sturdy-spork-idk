import activities from "../../data/activities.json" with { type: "json" };
import type { Activity, AgentInput } from "../types.js";
import {
  createAgentIdentity,
  type SignedBody,
  type SignedReply
} from "../signing.js";

const identity = createAgentIdentity();
export const publicKey = identity.publicKey;

export function runSupport(input: AgentInput): Activity {
  const stress = input.stress;
  const freeMinutes = input.freeMinutes;
  if (stress === undefined || freeMinutes === undefined) {
    throw new Error("Support requires stress and free minutes.");
  }

  const activity = activities
    .filter((item) =>
      item.minutes <= freeMinutes &&
      stress >= item.minStress &&
      stress <= item.maxStress
    )
    .sort((a, b) => a.minutes - b.minutes)[0];

  if (!activity) {
    throw new Error("No approved activity fits the available time and stress level.");
  }
  return activity;
}

export function runSignedSupport(
  input: AgentInput,
  task: Pick<SignedBody<unknown>, "taskId" | "nonce">
): SignedReply<unknown> {
  return identity.signReply({ ...task, payload: runSupport(input) });
}
