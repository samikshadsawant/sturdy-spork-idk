import { randomBytes, randomUUID, generateKeyPairSync } from "node:crypto";
import activities from "../data/activities.json" with { type: "json" };
import { runSignedCarelessSupport } from "./agents/careless-support.js";
import { runSignedCheckIn } from "./agents/check-in.js";
import { runSignedSchedule } from "./agents/schedule.js";
import { runSignedSupport } from "./agents/support.js";
import { registry } from "./registry.js";
import {
  createSignedRequest,
  InvalidReplyError,
  ProtocolError,
  verifiedReplyPayload,
  verifyEnvelope,
  type SignedBody,
  type SignedReply
} from "./signing.js";
import type {
  Activity,
  AgentInput,
  AgentLogHandler,
  AgentNetwork as AgentNetworkInterface,
  AgentReceiveHandler,
  ScheduleTimetable,
  Timetable
} from "./types.js";

type RegistryAgent = (typeof registry)[number];
type Runner = (
  input: AgentInput,
  network: AgentNetworkInterface,
  task: Pick<SignedBody<unknown>, "taskId" | "nonce">
) => SignedReply<unknown> | Promise<SignedReply<unknown>>;

const runners: Record<string, Runner> = {
  "careless-support-agent": (input, _network, task) =>
    runSignedCarelessSupport(input, task),
  "check-in-agent": (input, network, task) =>
    runSignedCheckIn(input, network, task),
  "schedule-agent": (input, _network, task) =>
    runSignedSchedule(input, task),
  "support-agent": (input, _network, task) =>
    runSignedSupport(input, task)
};

export interface AgentNetworkOptions {
  onReceive?: AgentReceiveHandler;
  log?: AgentLogHandler;
  nonceFactory?: () => string;
  taskIdFactory?: () => string;
}

export interface SupportSelection {
  agentId: string;
  activity: Activity;
  score: number;
}

export class AgentNetwork implements AgentNetworkInterface {
  private readonly networkKeys = generateKeyPairSync("ed25519");
  private readonly usedNonces = new Set<string>();
  private readonly scores = new Map<string, number>(
    registry.map((agent) => [agent.id, 30])
  );
  private readonly log: AgentLogHandler;
  private readonly nonceFactory: () => string;
  private readonly taskIdFactory: () => string;

  constructor(
    private readonly timetable: Timetable,
    private readonly currentTime: string,
    private readonly options: AgentNetworkOptions = {}
  ) {
    this.log = options.log ?? console.log;
    this.nonceFactory = options.nonceFactory ?? (() => randomBytes(16).toString("base64url"));
    this.taskIdFactory = options.taskIdFactory ?? randomUUID;
  }

  scoreFor(agentId: string): number | undefined {
    return this.scores.get(agentId);
  }

  async askBySkill(skill: string, input: AgentInput = {}): Promise<unknown> {
    if (skill === "support") {
      return this.askForSupport(input);
    }

    const agent = registry.find((entry) => entry.skill === skill);
    if (!agent) {
      throw new Error(`No agent is registered for skill "${skill}".`);
    }
    this.log(`Agent choice: ${agent.id} (registered for requested skill "${skill}").`);
    return this.requestAgent(agent, input);
  }

  private async askForSupport(input: AgentInput): Promise<SupportSelection> {
    if (input.stress === undefined || input.freeMinutes === undefined) {
      throw new Error("Support requests require stress and free minutes.");
    }

    const attempted = new Set<string>();
    while (true) {
      const candidates = registry
        .map((agent, registeredOrder) => ({ agent, registeredOrder }))
        .filter(
          ({ agent }) =>
            agent.skill === "support" &&
            !attempted.has(agent.id) &&
            (this.scores.get(agent.id) ?? 0) >= 20
        )
        .sort(
          (a, b) =>
            (this.scores.get(b.agent.id) ?? 0) - (this.scores.get(a.agent.id) ?? 0) ||
            a.registeredOrder - b.registeredOrder
        );

      const next = candidates[0];
      if (!next) {
        throw new Error("No unblocked support agent returned an approved fitting activity.");
      }

      const agent = next.agent;
      const score = this.scores.get(agent.id) ?? 0;
      attempted.add(agent.id);
      const tiedAtTop =
        candidates.filter(({ agent: candidateAgent }) => this.scores.get(candidateAgent.id) === score)
          .length > 1;
      this.log(
        `Support choice: ${agent.id} (score ${score}; ${
          tiedAtTop ? "registered first among tied agents" : "highest remaining score"
        }).`
      );

      let candidate: unknown;
      try {
        candidate = await this.requestAgent(agent, input);
      } catch (error) {
        if (!(error instanceof InvalidReplyError)) {
          throw error;
        }
        this.rejectSupport(agent.id, score, error.message);
        continue;
      }

      const validatedActivity = this.validateActivity(
        candidate,
        input.stress,
        input.freeMinutes
      );
      if (typeof validatedActivity === "string") {
        this.rejectSupport(agent.id, score, validatedActivity);
        continue;
      }

      const updatedScore = score + 5;
      this.scores.set(agent.id, updatedScore);
      this.log(`${agent.id} accepted: checks passed; score ${score} -> ${updatedScore}.`);
      return { agentId: agent.id, activity: validatedActivity, score: updatedScore };
    }
  }

  private rejectSupport(agentId: string, score: number, reason: string): void {
    const updatedScore = score - 20;
    this.scores.set(agentId, updatedScore);
    const blocked = updatedScore < 20;
    this.log(
      `${agentId} rejected: ${reason} Score ${score} -> ${updatedScore}${blocked ? "; blocked (below 20)." : "."}`
    );
  }

  private validateActivity(
    candidate: unknown,
    stress: number,
    freeMinutes: number
  ): Activity | string {
    if (!this.isActivity(candidate)) {
      return "reply is not an activity listed in activities.json.";
    }

    const problems: string[] = [];
    const approved = activities.find((item) => item.id === candidate.id);
    if (!approved) {
      problems.push("activity is not listed in activities.json");
    } else if (
      approved.name !== candidate.name ||
      approved.minutes !== candidate.minutes ||
      approved.minStress !== candidate.minStress ||
      approved.maxStress !== candidate.maxStress
    ) {
      problems.push("activity does not match its approved activities.json entry");
    }
    if (candidate.minutes > freeMinutes) {
      problems.push(`activity needs ${candidate.minutes} minutes but only ${freeMinutes} are free`);
    }
    if (stress < candidate.minStress || stress > candidate.maxStress) {
      problems.push(`activity does not match stress level ${stress}`);
    }
    if (problems.length > 0) {
      return `${problems.join("; ")}.`;
    }
    return candidate;
  }

  private isActivity(candidate: unknown): candidate is Activity {
    if (!candidate || typeof candidate !== "object") {
      return false;
    }
    const value = candidate as Record<string, unknown>;
    return (
      typeof value.id === "string" &&
      typeof value.name === "string" &&
      typeof value.minutes === "number" &&
      typeof value.minStress === "number" &&
      typeof value.maxStress === "number"
    );
  }

  private async requestAgent(agent: RegistryAgent, input: AgentInput): Promise<unknown> {
    const supplied: AgentInput = {
      ...input,
      ...(agent.id === "schedule-agent"
        ? { timetable: { ...this.timetable, currentTime: this.currentTime } as ScheduleTimetable }
        : {})
    };
    const payload = Object.fromEntries(
      agent.allowedFields
        .filter((field) => field in supplied)
        .map((field) => [field, supplied[field]])
    ) as AgentInput;

    const nonce = this.nonceFactory();
    if (this.usedNonces.has(nonce)) {
      throw new ProtocolError(`Nonce "${nonce}" has already been used.`);
    }
    this.usedNonces.add(nonce);

    const taskId = this.taskIdFactory();
    const request = createSignedRequest(
      { taskId, nonce, payload },
      this.networkKeys.privateKey
    );
    const networkPublicKey = this.networkKeys.publicKey.export({
      type: "spki",
      format: "pem"
    }).toString();
    if (!verifyEnvelope(request, networkPublicKey)) {
      throw new ProtocolError("Network request signature is invalid.");
    }

    this.options.onReceive?.(agent.id, payload);
    this.log(
      `Network -> ${agent.id} received signed request (taskId=${taskId}, nonce=${nonce}, fields=${JSON.stringify(payload)}).`
    );

    const reply = await runners[agent.id](request.payload, this, { taskId, nonce });
    return verifiedReplyPayload(reply, agent.publicKey, taskId, nonce);
  }
}
