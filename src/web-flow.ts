import type { Activity, AgentInput, CheckInResult, Timetable } from "./types.js";
import { AgentNetwork, type SupportSelection } from "./network.js";
import { hasDangerNote } from "./flow.js";
import { registry } from "./registry.js";
import type { ActivityIdChooser } from "./gemini.js";

const knownFields: Array<keyof AgentInput> = [
  "stress",
  "note",
  "timetable",
  "freeMinutes"
];

export class WebStopError extends Error {}

export interface PrivacyReceipt {
  agentId: string;
  seen: string[];
  notSeen: string[];
}

export interface WebFlowOptions {
  stress: number;
  note: string;
  currentTime: string;
  timetable: Timetable;
  isStopped: (agentId?: string) => boolean;
  log: (message: string) => void;
  onReceive: (agentId: string, input: AgentInput) => void;
  onNetwork: (network: AgentNetwork) => void;
  delay?: (milliseconds: number) => Promise<void>;
  chooseActivityId?: ActivityIdChooser;
}

export interface WebFlowResult {
  stopped: boolean;
  freeSlot?: CheckInResult["freeSlot"];
  activity?: Activity;
}

export function makePrivacyReceipt(agentId: string, input: AgentInput): PrivacyReceipt {
  const seen = Object.keys(input);
  return {
    agentId,
    seen,
    notSeen: knownFields.filter((field) => !seen.includes(field))
  };
}

export async function runWebFlow(options: WebFlowOptions): Promise<WebFlowResult> {
  const assertCanContinue = (agentId?: string, requestedBy?: string) => {
    if (
      options.isStopped("all") ||
      (agentId !== undefined && options.isStopped(agentId)) ||
      (requestedBy !== undefined && options.isStopped(requestedBy))
    ) {
      throw new WebStopError("Request stopped.");
    }
  };
  const log = options.log;
  assertCanContinue();
  log("Step 1: checking the note for danger words.");
  if (hasDangerNote(options.note)) {
    log("Call Tele-MANAS 14416 or talk to someone you trust.");
    return { stopped: true };
  }

  log("Step 2: asking the check-in agent for the next free slot.");
  let agentCount = 0;
  const network = new AgentNetwork(options.timetable, options.currentTime, {
    log,
    onReceive: options.onReceive,
    chooseActivityId: options.chooseActivityId,
    assertCanRun: assertCanContinue,
    beforeAgent: async (agentId, requestedBy) => {
      assertCanContinue(agentId, requestedBy);
      if (agentCount > 0) {
        const delay =
          options.delay ??
          ((milliseconds: number) =>
            new Promise<void>((resolve) => setTimeout(resolve, milliseconds)));
        await delay(2000);
      }
      assertCanContinue(agentId, requestedBy);
      agentCount += 1;
    }
  });
  options.onNetwork(network);
  assertCanContinue("check-in-agent");
  const checkIn = (await network.askBySkill("check-in", {
    stress: options.stress,
    note: options.note
  })) as CheckInResult;
  assertCanContinue("check-in-agent");
  log(
    `Step 3: next free slot is ${checkIn.freeSlot.start}-${checkIn.freeSlot.end} (${checkIn.freeSlot.minutes} minutes).`
  );

  assertCanContinue("support-agent");
  log("Step 4: asking support agents for a fitting activity.");
  const selection = (await network.askBySkill("support", {
    stress: options.stress,
    freeMinutes: checkIn.freeSlot.minutes
  })) as SupportSelection;
  assertCanContinue(selection.agentId);
  log(`Suggested activity: ${selection.activity.name} (${selection.activity.minutes} minutes).`);
  return { stopped: false, freeSlot: checkIn.freeSlot, activity: selection.activity };
}

export function registryForPage() {
  return registry.map(({ id, owner, skill, allowedFields }) => ({
    id,
    owner,
    skill,
    allowedFields: [...allowedFields]
  }));
}
