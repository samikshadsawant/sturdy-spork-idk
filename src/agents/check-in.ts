import type { AgentInput, AgentNetwork, CheckInResult, FreeSlot } from "../types.js";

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
