import type {
  Activity,
  AgentDataField,
  AgentFieldRequestHandler,
  AgentInput,
  CheckInResult,
  Timetable
} from "./types.js";
import { AgentNetwork, type SupportSelection } from "./network.js";
import { hasDangerNote } from "./flow.js";
import { registry } from "./registry.js";
import type { ActivityIdChooser } from "./gemini.js";

const knownFields: Array<keyof AgentInput> = [
  "stress",
  "note",
  "timetable",
  "freeMinutes",
  "teacher"
];

export class WebStopError extends Error {}

export interface PrivacyReceipt {
  agentId: string;
  seen: string[];
  notSeen: string[];
  refused?: string[];
}

export interface WebFlowOptions {
  stress: number;
  note: string;
  currentTime: string;
  timetable: Timetable;
  isStopped: (agentId?: string) => boolean;
  log: (message: string) => void;
  onReceive: (agentId: string, input: AgentInput) => void;
  onFieldRequest?: AgentFieldRequestHandler;
  onNetwork: (network: AgentNetwork) => void;
  onStep?: (step: "check-in" | "schedule" | "support") => void;
  delay?: (milliseconds: number) => Promise<void>;
  chooseActivityId?: ActivityIdChooser;
  onGeminiRequest?: (sent: {
    stress: number;
    freeMinutes: number;
    activities: readonly Activity[];
  }) => void;
}

export interface WebFlowResult {
  stopped: boolean;
  freeSlot?: CheckInResult["freeSlot"];
  activity?: Activity;
}

export interface SupportStepOptions {
  network: AgentNetwork;
  stress: number;
  freeMinutes: number;
  excludedActivityIds: readonly string[];
  isStopped: (agentId?: string) => boolean;
  log: (message: string) => void;
}

export async function runSupportStep(options: SupportStepOptions): Promise<SupportSelection> {
  const checkStopped = (agentId?: string) => {
    if (
      options.isStopped("all") ||
      (agentId !== undefined && options.isStopped(agentId))
    ) {
      throw new WebStopError("Support request stopped.");
    }
  };
  checkStopped();
  options.log("Asking support agents for an activity that has not been shown.");
  const selection = await options.network.askSupport(
    { stress: options.stress, freeMinutes: options.freeMinutes },
    options.excludedActivityIds
  );
  checkStopped(selection.agentId);
  options.log(
    `Suggested activity: ${selection.activity.name} (${selection.activity.minutes} minutes).`
  );
  return selection;
}

export function makePrivacyReceipt(agentId: string, input: AgentInput): PrivacyReceipt {
  const seen = Object.keys(input);
  return {
    agentId,
    seen,
    notSeen: knownFields.filter((field) => !seen.includes(field))
  };
}

export function makeFieldRequestReceipt(
  agentId: string,
  requestedFields: readonly AgentDataField[],
  returnedFields: readonly AgentDataField[],
  denied: boolean
): PrivacyReceipt {
  const seen = [...returnedFields];
  return {
    agentId: `${agentId} (extra field request)`,
    seen,
    notSeen: knownFields.filter((field) => !seen.includes(field)),
    ...(denied ? { refused: [...requestedFields] } : {})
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
  options.onStep?.("check-in");
  let agentCount = 0;
  const network = new AgentNetwork(options.timetable, options.currentTime, {
    log,
    onReceive: options.onReceive,
    onFieldRequest: options.onFieldRequest,
    chooseActivityId: options.chooseActivityId,
    onGeminiRequest: options.onGeminiRequest,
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

  assertCanContinue();
  options.onStep?.("support");
  log("Step 4: asking support agents for a fitting activity.");
  const selection = await runSupportStep({
    network,
    stress: options.stress,
    freeMinutes: checkIn.freeSlot.minutes,
    excludedActivityIds: [],
    isStopped: options.isStopped,
    log
  });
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
