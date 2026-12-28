export interface TimetableSlot {
  start: string;
  end: string;
  status: "busy" | "free";
}

export interface Timetable {
  teacher: string;
  slots: TimetableSlot[];
}

export interface ScheduleTimetable extends Timetable {
  currentTime: string;
}

export interface FreeSlot {
  start: string;
  end: string;
  minutes: number;
}

export interface Activity {
  id: string;
  name: string;
  minutes: number;
  minStress: number;
  maxStress: number;
}

export interface AgentInput {
  stress?: number;
  note?: string;
  timetable?: ScheduleTimetable;
  freeMinutes?: number;
  teacher?: string;
}

export type AgentDataField = keyof AgentInput;

export interface AgentNetwork {
  askBySkill(skill: string, input?: AgentInput): Promise<unknown>;
  requestFields(fields: readonly AgentDataField[]): Partial<AgentInput>;
}

export type AgentReceiveHandler = (agentId: string, input: AgentInput) => void;
export type AgentFieldRequestHandler = (
  agentId: string,
  requestedFields: readonly AgentDataField[],
  returnedFields: readonly AgentDataField[],
  denied: boolean
) => void;
export type AgentLogHandler = (message: string) => void;

export interface CheckInResult {
  freeSlot: FreeSlot;
}
