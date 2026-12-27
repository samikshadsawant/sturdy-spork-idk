import type { AgentInput, AgentNetwork, CheckInResult, FreeSlot } from "../types.js";
import {
  createAgentIdentity,
  type SignedBody,
  type SignedReply
} from "../signing.js";

const identity = createAgentIdentity();
export const publicKey = identity.publicKey;

export async function runCheckIn(
  input: AgentInput,
  network: AgentNetwork
): Promise<CheckInResult> {
  if (input.stress === undefined || input.note === undefined) {
    throw new Error("Check-in requires stress and note.");
  }

  console.log("Check-in: asking the network for the next free slot.");
  const result = await network.askBySkill("schedule");
  return { freeSlot: result as FreeSlot };
}

export async function runSignedCheckIn(
  input: AgentInput,
  network: AgentNetwork,
  task: Pick<SignedBody<unknown>, "taskId" | "nonce">
): Promise<SignedReply<unknown>> {
  return identity.signReply({
    ...task,
    payload: await runCheckIn(input, network)
  });
}
