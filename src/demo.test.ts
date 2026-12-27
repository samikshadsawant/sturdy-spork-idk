import assert from "node:assert/strict";
import test from "node:test";
import { runFlow } from "./flow.js";
import type { AgentInput, Timetable } from "./types.js";

const timetable: Timetable = {
  teacher: "Test Teacher",
  slots: [
    { start: "10:00", end: "10:30", status: "busy" },
    { start: "10:30", end: "11:00", status: "free" }
  ]
};

test("schedule agent receives no note", async () => {
  const received: Array<{ agentId: string; input: AgentInput }> = [];
  await runFlow({
    stress: 4,
    note: "A difficult class",
    currentTime: "10:00",
    timetable,
    log: () => {},
    onReceive: (agentId, input) => received.push({ agentId, input })
  });

  const scheduleInput = received.find(({ agentId }) => agentId === "schedule-agent")?.input;
  assert.ok(scheduleInput);
  assert.deepEqual(Object.keys(scheduleInput), ["timetable"]);
  assert.equal("note" in scheduleInput, false);
});

test("suggested activity fits the next free slot", async () => {
  const result = await runFlow({
    stress: 4,
    note: "A difficult class",
    currentTime: "10:00",
    timetable,
    log: () => {}
  });

  assert.ok(result.activity);
  assert.ok(result.freeSlot);
  assert.ok(result.activity.minutes <= result.freeSlot.minutes);
});

test("danger note stops before any agent receives data", async () => {
  const received: Array<{ agentId: string; input: AgentInput }> = [];
  const result = await runFlow({
    stress: 4,
    note: "I might hurt myself",
    currentTime: "10:00",
    timetable,
    log: () => {},
    onReceive: (agentId, input) => received.push({ agentId, input })
  });

  assert.equal(result.stopped, true);
  assert.deepEqual(received, []);
});
