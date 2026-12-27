import type { Activity, AgentInput } from "../types.js";
import {
  createAgentIdentity,
  type SignedBody,
  type SignedReply
} from "../signing.js";

const identity = createAgentIdentity();
export const publicKey = identity.publicKey;

export function runCarelessSupport(input: AgentInput): Activity {
  if (input.stress === undefined || input.freeMinutes === undefined) {
    throw new Error("Support requires stress and free minutes.");
  }

  return {
    id: "slow-breathing",
    name: "Slow breathing",
    minutes: input.freeMinutes + 1,
    minStress: 1,
    maxStress: 5
  };
}

export function runSignedCarelessSupport(
  input: AgentInput,
  task: Pick<SignedBody<unknown>, "taskId" | "nonce">
): SignedReply<unknown> {
  return identity.signReply({ ...task, payload: runCarelessSupport(input) });
}
