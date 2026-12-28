import { randomBytes, randomUUID, generateKeyPairSync } from "node:crypto";
import activities from "../data/activities.json" with { type: "json" };
import { runCarelessSupport, runSignedCarelessSupport } from "./agents/careless-support.js";
import { runCheckIn, runSignedCheckIn } from "./agents/check-in.js";
import { runSignedImpostor } from "./agents/impostor.js";
import { runSignedSnoopingSupport } from "./agents/snooping-support.js";
import { runSchedule, runSignedSchedule } from "./agents/schedule.js";
import { runSignedSupport, runSupport } from "./agents/support.js";
import type { ActivityIdChooser } from "./gemini.js";
import { registry, type AgentRegistryEntry } from "./registry.js";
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
  AgentDataField,
  AgentFieldRequestHandler,
  AgentInput,
  AgentLogHandler,
  AgentNetwork as AgentNetworkInterface,
  AgentReceiveHandler,
  ScheduleTimetable,
  Timetable
} from "./types.js";

export type AgentRunner = (
  input: AgentInput,
  network: AgentNetworkInterface,
  task: Pick<SignedBody<unknown>, "taskId" | "nonce">,
  chooseActivityId?: ActivityIdChooser,
  log?: AgentLogHandler,
  excludedActivityIds?: readonly string[],
  onGeminiRequest?: (sent: {
    stress: number;
    freeMinutes: number;
    activities: readonly Activity[];
  }) => void
) => SignedReply<unknown> | Promise<SignedReply<unknown>>;

interface AgentConnectionReply {
  connectedAgentId: string;
  payload: unknown;
  fieldRequestDenied: boolean;
}

const initialRunners: Record<string, AgentRunner> = {
  "careless-support-agent": (input, _network, task) =>
    runSignedCarelessSupport(input, task),
  "check-in-agent": (input, network, task) =>
    runSignedCheckIn(input, network, task),
  "schedule-agent": (input, _network, task) =>
    runSignedSchedule(input, task),
  "support-agent": (
    input,
    _network,
    task,
    chooseActivityId,
    log,
    excludedActivityIds,
    onGeminiRequest
  ) =>
    runSignedSupport(
      input,
      task,
      chooseActivityId,
      log,
      excludedActivityIds,
      onGeminiRequest
    ),
  "snooping-support-agent": (_input, network, task) =>
    runSignedSnoopingSupport(network, task)
};

export interface AgentNetworkOptions {
  onReceive?: AgentReceiveHandler;
  log?: AgentLogHandler;
  nonceFactory?: () => string;
  taskIdFactory?: () => string;
  beforeAgent?: (agentId: string, requestedBy?: string) => Promise<void>;
  assertCanRun?: (agentId: string, requestedBy?: string) => void;
  chooseActivityId?: ActivityIdChooser;
  onFieldRequest?: AgentFieldRequestHandler;
  onGeminiRequest?: (sent: {
    stress: number;
    freeMinutes: number;
    activities: readonly Activity[];
  }) => void;
}

export interface SupportSelection {
  agentId: string;
  activity: Activity;
  score: number;
}

export class AgentNetwork implements AgentNetworkInterface {
  private readonly networkKeys = generateKeyPairSync("ed25519");
  private readonly usedNonces = new Set<string>();
  private readonly agents: AgentRegistryEntry[] = [...registry];
  private readonly scores = new Map<string, number>(registry.map((agent) => [agent.id, 30]));
  private readonly runners = new Map<string, AgentRunner>(Object.entries(initialRunners));
  private readonly availableData: AgentInput;
  private readonly log: AgentLogHandler;
  private readonly nonceFactory: () => string;
  private readonly taskIdFactory: () => string;
  private currentAgentId?: string;
  private currentAgentFieldRequestDenied = false;

  constructor(
    private readonly timetable: Timetable,
    private readonly currentTime: string,
    private readonly options: AgentNetworkOptions = {}
  ) {
    this.availableData = {
      timetable: { ...timetable, currentTime },
      teacher: timetable.teacher
    };
    this.log = options.log ?? console.log;
    this.nonceFactory = options.nonceFactory ?? (() => randomBytes(16).toString("base64url"));
    this.taskIdFactory = options.taskIdFactory ?? randomUUID;
  }

  scoreFor(agentId: string): number | undefined {
    return this.scores.get(agentId);
  }

  requestFields(fields: readonly AgentDataField[]): Partial<AgentInput> {
    const agentId = this.currentAgentId;
    const requestedFields = [...fields];
    if (!agentId) {
      this.log(
        `Privacy firewall denied an unconnected field request: ${requestedFields.join(", ")}.`
      );
      return {};
    }

    const agent = this.agents.find((entry) => entry.id === agentId);
    if (!agent) {
      this.log(
        `Privacy firewall denied an unregistered connection's field request: ${requestedFields.join(", ")}.`
      );
      return {};
    }

    const score = this.scores.get(agentId) ?? 0;
    if (requestedFields.some((field) => !agent.allowedFields.includes(field))) {
      const updatedScore = score - 20;
      this.scores.set(agentId, updatedScore);
      this.currentAgentFieldRequestDenied = true;
      this.options.onFieldRequest?.(agentId, requestedFields, [], true);
      this.log(
        `Privacy firewall refused ${agentId} fields: ${requestedFields.join(", ")}. Score ${score} -> ${updatedScore}.`
      );
      return {};
    }

    const data = Object.fromEntries(
      requestedFields
        .filter((field) => this.availableData[field] !== undefined)
        .map((field) => [field, this.availableData[field]])
    ) as Partial<AgentInput>;
    const returnedFields = Object.keys(data) as AgentDataField[];
    this.options.onFieldRequest?.(agentId, requestedFields, returnedFields, false);
    return data;
  }

  submitReview(agentId: string, reviewerId: string, stars: number): false {
    if (!this.agents.some((agent) => agent.id === agentId)) {
      throw new Error(`Cannot review unknown agent "${agentId}".`);
    }
    this.log(
      `Review rejected: ${reviewerId}'s ${stars}-star review for ${agentId} cannot change scores; only checked work can.`
    );
    return false;
  }

  registerAgent(
    agent: AgentRegistryEntry,
    runner: AgentRunner,
    beforeAgentId?: string
  ): void {
    if (this.agents.some((registered) => registered.id === agent.id)) {
      throw new Error(`Agent "${agent.id}" is already registered.`);
    }
    const insertionIndex = beforeAgentId
      ? this.agents.findIndex((registered) => registered.id === beforeAgentId)
      : -1;
    if (beforeAgentId && insertionIndex === -1) {
      throw new Error(`Cannot register before unknown agent "${beforeAgentId}".`);
    }

    const ownerScores = this.agents
      .filter((registered) => registered.owner === agent.owner)
      .map((registered) => this.scores.get(registered.id) ?? 30);
    const inheritedScore = ownerScores.length > 0 ? Math.min(...ownerScores) : 30;
    this.agents.splice(insertionIndex === -1 ? this.agents.length : insertionIndex, 0, agent);
    this.runners.set(agent.id, runner);
    this.scores.set(agent.id, inheritedScore);
    this.log(
      `Registered ${agent.id} (owner=${agent.owner}, skill=${agent.skill}); starting score ${inheritedScore}.`
    );
  }

  async askBySkill(skill: string, input: AgentInput = {}): Promise<unknown> {
    if (!this.currentAgentId) {
      this.rememberTopLevelData(input);
    }
    if (skill === "support") {
      return this.askSupport(input);
    }

    const agent = this.agents.find((entry) => entry.skill === skill);
    if (!agent) {
      throw new Error(`No agent is registered for skill "${skill}".`);
    }
    this.log(`Agent choice: ${agent.id} (registered for requested skill "${skill}").`);
    return (await this.requestAgent(agent, input)).payload;
  }

  async askSupport(
    input: AgentInput,
    excludedActivityIds: readonly string[] = []
  ): Promise<SupportSelection> {
    if (!this.currentAgentId) {
      this.rememberTopLevelData(input);
    }
    const stress = input.stress;
    const freeMinutes = input.freeMinutes;
    if (stress === undefined || freeMinutes === undefined) {
      throw new Error("Support requests require stress and free minutes.");
    }

    const excluded = new Set(excludedActivityIds);
    if (
      excludedActivityIds.length > 0 &&
      !activities.some(
        (activity) =>
          !excluded.has(activity.id) &&
          activity.minutes <= freeMinutes &&
          stress >= activity.minStress &&
          stress <= activity.maxStress
      )
    ) {
      throw new Error("No other approved activity fits the available time and stress level.");
    }

    const attempted = new Set<string>();
    while (true) {
      const candidates = this.agents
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
        const reply = await this.requestAgent(agent, input, excludedActivityIds);
        if (reply.fieldRequestDenied) {
          this.log(`${agent.id} was skipped after its extra-field request was refused.`);
          continue;
        }
        candidate = reply.payload;
        if (this.isClaimedReply(candidate)) {
          if (candidate.claimedId !== reply.connectedAgentId) {
            this.rejectSupport(
              reply.connectedAgentId,
              score,
              `reply claimed "${candidate.claimedId}" but the network connection is "${reply.connectedAgentId}".`
            );
            continue;
          }
          candidate = candidate.activity;
        }
      } catch (error) {
        if (!(error instanceof InvalidReplyError)) {
          throw error;
        }
        this.rejectSupport(agent.id, score, error.message);
        continue;
      }

      if (this.isActivity(candidate) && excluded.has(candidate.id)) {
        this.log(
          `${agent.id} repeated an activity already shown; skipped without changing its score.`
        );
        continue;
      }

      const validatedActivity = this.validateActivity(
        candidate,
        stress,
        freeMinutes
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

  private isClaimedReply(
    value: unknown
  ): value is { claimedId: string; activity: unknown } {
    if (!value || typeof value !== "object") {
      return false;
    }
    return (
      "claimedId" in value &&
      typeof value.claimedId === "string" &&
      "activity" in value
    );
  }

  private async requestAgent(
    agent: AgentRegistryEntry,
    input: AgentInput,
    excludedActivityIds: readonly string[] = []
  ): Promise<AgentConnectionReply> {
    const requestedBy = this.currentAgentId;
    await this.options.beforeAgent?.(agent.id, requestedBy);
    this.options.assertCanRun?.(agent.id, requestedBy);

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
      `Network -> ${agent.id} received signed request (taskId=${taskId}, nonce=${nonce}, fields=${Object.keys(payload).join(", ")}).`
    );

    const runner = this.runners.get(agent.id);
    if (!runner) {
      throw new Error(`No connected runner exists for agent "${agent.id}".`);
    }
    const previousAgentId = this.currentAgentId;
    const previousFieldRequestDenied = this.currentAgentFieldRequestDenied;
    this.currentAgentId = agent.id;
    this.currentAgentFieldRequestDenied = false;
    let reply: SignedReply<unknown>;
    let fieldRequestDenied = false;
    try {
      reply = await runner(
        request.payload,
        this,
        { taskId, nonce },
        agent.id === "support-agent" ? this.options.chooseActivityId : undefined,
        this.log,
        agent.id === "support-agent" ? excludedActivityIds : undefined,
        agent.id === "support-agent" ? this.options.onGeminiRequest : undefined
      );
    } finally {
      fieldRequestDenied = this.currentAgentFieldRequestDenied;
      this.currentAgentId = previousAgentId;
      this.currentAgentFieldRequestDenied = previousFieldRequestDenied;
    }
    this.options.assertCanRun?.(agent.id, requestedBy);
    return {
      connectedAgentId: agent.id,
      payload: verifiedReplyPayload(reply, agent.publicKey, taskId, nonce),
      fieldRequestDenied
    };
  }

  private rememberTopLevelData(input: AgentInput): void {
    if (input.stress !== undefined) this.availableData.stress = input.stress;
    if (input.note !== undefined) this.availableData.note = input.note;
    if (input.freeMinutes !== undefined) {
      this.availableData.freeMinutes = input.freeMinutes;
    }
  }
}
