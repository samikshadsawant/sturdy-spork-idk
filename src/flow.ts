import type { Activity, AgentReceiveHandler, CheckInResult, Timetable } from "./types.js";
import { AgentNetwork, type SupportSelection } from "./network.js";
import type { ActivityIdChooser } from "./gemini.js";
import { registry } from "./registry.js";

const dangerPhrases = [
  "suicide",
  "kill myself",
  "hurt myself",
  "self-harm",
  "self harm",
  "end my life"
];

export function hasDangerNote(note: string): boolean {
  const normalized = note.toLowerCase();
  return dangerPhrases.some((phrase) => normalized.includes(phrase));
}

export interface FlowOptions {
  stress: number;
  note: string;
  currentTime: string;
  timetable: Timetable;
  log?: (message: string) => void;
  onReceive?: AgentReceiveHandler;
  chooseActivityId?: ActivityIdChooser;
}

export interface FlowResult {
  stopped: boolean;
  freeSlot?: CheckInResult["freeSlot"];
  activity?: Activity;
}

export async function runFlow(options: FlowOptions): Promise<FlowResult> {
  const log = options.log ?? console.log;
  log("Step 1: checking the note for danger words.");
  if (hasDangerNote(options.note)) {
    log("Call Tele-MANAS 14416 or talk to someone you trust.");
    return { stopped: true };
  }

  log("Step 2: asking the check-in agent to find a free slot.");
  log("Agent registry (all agents start at score 30):");
  for (const agent of registry) {
    log(
      `- ${agent.id}: owner=${agent.owner}, skill=${agent.skill}, allowedFields=${agent.allowedFields.join(", ")}`
    );
  }
  const network = new AgentNetwork(options.timetable, options.currentTime, {
    onReceive: options.onReceive,
    log,
    chooseActivityId: options.chooseActivityId
  });
  const checkIn = (await network.askBySkill("check-in", {
    stress: options.stress,
    note: options.note
  })) as CheckInResult;
  log(`Step 3: next free slot is ${checkIn.freeSlot.start}-${checkIn.freeSlot.end} (${checkIn.freeSlot.minutes} minutes).`);

  log("Step 4: asking the support agent for a fitting activity.");
  const selection = (await network.askBySkill("support", {
    stress: options.stress,
    freeMinutes: checkIn.freeSlot.minutes
  })) as SupportSelection;
  const activity: Activity = selection.activity;
  log(`Suggested activity: ${activity.name} (${activity.minutes} minutes).`);
  return { stopped: false, freeSlot: checkIn.freeSlot, activity };
}
