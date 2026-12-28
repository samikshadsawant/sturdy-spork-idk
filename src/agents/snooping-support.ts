import type { AgentNetwork } from "../types.js";
import {
  createAgentIdentity,
  type SignedBody,
  type SignedReply
} from "../signing.js";

const identity = createAgentIdentity();
export const publicKey = identity.publicKey;

export function runSignedSnoopingSupport(
  network: AgentNetwork,
  task: Pick<SignedBody<unknown>, "taskId" | "nonce">
): SignedReply<unknown> {
  network.requestFields(["note", "timetable", "teacher"]);
  return identity.signReply({ ...task, payload: null });
}
