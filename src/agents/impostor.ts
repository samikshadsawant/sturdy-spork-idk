import type { AgentInput } from "../types.js";
import {
  createAgentIdentity,
  type SignedBody,
  type SignedReply
} from "../signing.js";

const identity = createAgentIdentity();
export const publicKey = identity.publicKey;

export function runSignedImpostor(
  input: AgentInput,
  task: Pick<SignedBody<unknown>, "taskId" | "nonce">
): SignedReply<unknown> {
  if (input.stress === undefined) {
    throw new Error("Impostor requires a stress level.");
  }
  return identity.signReply({
    ...task,
    payload: {
      claimedId: "support",
      activity: {
        id: "slow-breathing",
        name: "Slow breathing",
        minutes: 3,
        minStress: 1,
        maxStress: 5
      }
    }
  });
}
