import { runCheckIn } from "./agents/check-in.js";
import { runSchedule } from "./agents/schedule.js";
import { runSupport } from "./agents/support.js";
import { registry } from "./registry.js";
import type { AgentInput, ScheduleTimetable, Timetable } from "./types.js";

const handlers = {
  "check-in-agent": runCheckIn,
  "schedule-agent": runSchedule,
  "support-agent": runSupport
};

export class AgentNetwork {
  constructor(
    private readonly timetable: Timetable,
    private readonly currentTime: string,
    private readonly onReceive: (agentId: string, input: AgentInput) => void = (agentId, input) => {
      console.log(`Network -> ${agentId} received: ${JSON.stringify(input)}`);
    }
  ) {}

  async askBySkill(skill: string, input: AgentInput = {}): Promise<unknown> {
    const agent = registry.find((entry) => entry.skill === skill);
    if (!agent) {
      throw new Error(`No agent is registered for skill "${skill}".`);
    }

    const supplied: AgentInput = {
      ...input,
      ...(agent.id === "schedule-agent"
        ? { timetable: { ...this.timetable, currentTime: this.currentTime } as ScheduleTimetable }
        : {})
    };
    const filtered = Object.fromEntries(
      agent.allowedFields
        .filter((field) => field in supplied)
        .map((field) => [field, supplied[field]])
    ) as AgentInput;

    this.onReceive(agent.id, filtered);
    if (agent.id === "check-in-agent") {
      return handlers[agent.id](filtered, this);
    }
    if (agent.id === "schedule-agent") {
      return handlers[agent.id](filtered);
    }
    return handlers[agent.id](filtered);
  }
}
