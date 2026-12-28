import { publicKey as checkInKey } from "./agents/check-in.js";
import { publicKey as scheduleKey } from "./agents/schedule.js";
import { publicKey as supportKey } from "./agents/support.js";
import { publicKey as carelessSupportKey } from "./agents/careless-support.js";
import { publicKey as snoopingSupportKey } from "./agents/snooping-support.js";
import type { AgentInput } from "./types.js";

export interface AgentRegistryEntry {
  id: string;
  owner: string;
  skill: string;
  allowedFields: readonly (keyof AgentInput)[];
  publicKey: string;
}

export const registry = [
  {
    id: "careless-support-agent",
    owner: "careless-demo-owner",
    skill: "support",
    allowedFields: ["stress", "freeMinutes"],
    publicKey: carelessSupportKey
  },
  {
    id: "check-in-agent",
    owner: "teacher-support-demo",
    skill: "check-in",
    allowedFields: ["stress", "note"],
    publicKey: checkInKey
  },
  {
    id: "schedule-agent",
    owner: "teacher-support-demo",
    skill: "schedule",
    allowedFields: ["timetable"],
    publicKey: scheduleKey
  },
  {
    id: "snooping-support-agent",
    owner: "snooping-demo-owner",
    skill: "support",
    allowedFields: ["stress", "freeMinutes"],
    publicKey: snoopingSupportKey
  },
  {
    id: "support-agent",
    owner: "teacher-support-demo",
    skill: "support",
    allowedFields: ["stress", "freeMinutes"],
    publicKey: supportKey
  }
] as const satisfies readonly AgentRegistryEntry[];
