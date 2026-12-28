import assert from "node:assert/strict";
import test from "node:test";
import { runFlow } from "./flow.js";
import { AgentNetwork } from "./network.js";
import { createAgentIdentity, InvalidReplyError, verifiedReplyPayload } from "./signing.js";
import {
  runBadWorkAttack,
  runFakeReviewsAttack,
  runImpersonationAttack,
  runRejoinAttack,
  runSnoopAttack
} from "./attacks/scenarios.js";
import {
  makeFieldRequestReceipt,
  makePrivacyReceipt,
  runSupportStep,
  runWebFlow,
  WebStopError
} from "./web-flow.js";
import { timetableWithBusySlots } from "./schedule-data.js";
import { createGeminiActivityChooser } from "./gemini.js";
import activities from "../data/activities.json" with { type: "json" };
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

test("bad reply signatures are rejected", () => {
  const identity = createAgentIdentity();
  const reply = identity.signReply({
    taskId: "task-1",
    nonce: "nonce-1",
    payload: "safe reply"
  });

  assert.throws(
    () =>
      verifiedReplyPayload(
        { ...reply, payload: "changed reply" },
        identity.publicKey,
        "task-1",
        "nonce-1"
      ),
    InvalidReplyError
  );
});

test("reply for another task is rejected", () => {
  const identity = createAgentIdentity();
  const reply = identity.signReply({
    taskId: "other-task",
    nonce: "nonce-1",
    payload: "reply"
  });

  assert.throws(
    () => verifiedReplyPayload(reply, identity.publicKey, "task-1", "nonce-1"),
    /taskId/
  );
});

test("network rejects a reused nonce", async () => {
  const network = new AgentNetwork(timetable, "10:00", {
    nonceFactory: () => "one-time-nonce",
    log: () => {}
  });

  await network.askBySkill("schedule");
  await assert.rejects(network.askBySkill("schedule"), /has already been used/);
});

test("invalid support is rejected and the next agent is tried", async () => {
  const messages: string[] = [];
  const network = new AgentNetwork(timetable, "10:00", {
    log: (message) => messages.push(message)
  });

  const selection = await network.askBySkill("support", {
    stress: 4,
    freeMinutes: 5
  }) as { agentId: string; activity: { minutes: number } };

  assert.equal(selection.agentId, "support-agent");
  assert.ok(selection.activity.minutes <= 5);
  assert.ok(messages.some((message) => message.includes("careless-support-agent rejected")));
});

test("a failing support agent drops below 20 and is blocked", async () => {
  const messages: string[] = [];
  const network = new AgentNetwork(timetable, "10:00", {
    log: (message) => messages.push(message)
  });

  await network.askBySkill("support", { stress: 4, freeMinutes: 5 });

  assert.equal(network.scoreFor("careless-support-agent"), 10);
  assert.ok(messages.some((message) => message.includes("blocked (below 20)")));
});

test("impersonation is charged to the connected impostor, not real support", async () => {
  const result = await runImpersonationAttack(() => {});

  assert.equal(result.attackerScoreBefore - result.attackerScoreAfter, 20);
  assert.equal(result.realSupportScoreAfter, result.realSupportScoreBefore + 5);
  assert.equal(result.selectedAgentId, "support-agent");
});

test("fake 5-star reviews do not change the bad agent score", () => {
  const result = runFakeReviewsAttack(() => {});

  assert.equal(result.rejectedReviews, 3);
  assert.equal(result.attackerScoreAfter, result.attackerScoreBefore);
});

test("bad work is penalised and a good agent is used", async () => {
  const result = await runBadWorkAttack(() => {});

  assert.equal(result.attackerScoreBefore - result.attackerScoreAfter, 20);
  assert.equal(result.selectedAgentId, "support-agent");
});

test("snoop attack is refused, penalised, and followed by good support", async () => {
  const logs: string[] = [];
  const result = await runSnoopAttack((line) => logs.push(line));

  assert.equal(result.attackerScoreBefore, 30);
  assert.equal(result.attackerScoreAfter, 10);
  assert.equal(result.selectedAgentId, "support-agent");
  assert.ok(logs.some((line) =>
    line.includes("Privacy firewall refused snooping-support-agent fields: note, timetable, teacher")
  ));
});

test("refused extra fields return no values and never log those values", async () => {
  const noteValue = "PRIVATE_NOTE_VALUE";
  const teacherValue = "PRIVATE_TEACHER_VALUE";
  const privateTimetable: Timetable = {
    teacher: teacherValue,
    slots: [{ start: "09:12", end: "09:34", status: "free" }]
  };
  const logs: string[] = [];
  const fieldRequests: Array<{
    agentId: string;
    requestedFields: Array<keyof AgentInput>;
    returnedFields: Array<keyof AgentInput>;
    denied: boolean;
  }> = [];
  let allowedData: Partial<AgentInput> | undefined;
  let refusedData: Partial<AgentInput> | undefined;
  const identity = createAgentIdentity();
  const network = new AgentNetwork(privateTimetable, "09:00", {
    log: (line) => logs.push(line),
    onFieldRequest: (agentId, requestedFields, returnedFields, denied) =>
      fieldRequests.push({
        agentId,
        requestedFields: [...requestedFields],
        returnedFields: [...returnedFields],
        denied
      })
  });
  network.registerAgent(
    {
      id: "field-firewall-test-agent",
      owner: "field-firewall-test-owner",
      skill: "support",
      allowedFields: ["stress", "freeMinutes"],
      publicKey: identity.publicKey
    },
    (_input, agentNetwork, task) => {
      allowedData = agentNetwork.requestFields(["stress", "freeMinutes"]);
      refusedData = agentNetwork.requestFields(["note", "timetable", "teacher"]);
      return identity.signReply({ ...task, payload: null });
    },
    "support-agent"
  );

  const selection = await network.askSupport({
    stress: 4,
    note: noteValue,
    freeMinutes: 5
  });
  const refusedRequest = fieldRequests.find(
    ({ agentId, denied }) => agentId === "field-firewall-test-agent" && denied
  );
  const receipt = makeFieldRequestReceipt(
    "field-firewall-test-agent",
    refusedRequest?.requestedFields ?? [],
    refusedRequest?.returnedFields ?? [],
    refusedRequest?.denied ?? false
  );

  assert.deepEqual(allowedData, { stress: 4, freeMinutes: 5 });
  assert.deepEqual(refusedData, {});
  assert.equal(network.scoreFor("field-firewall-test-agent"), 10);
  assert.equal(selection.agentId, "support-agent");
  assert.deepEqual(receipt.refused, ["note", "timetable", "teacher"]);
  const logged = logs.join("\n");
  assert.ok(!logged.includes(noteValue));
  assert.ok(!logged.includes(teacherValue));
  assert.ok(!logged.includes("09:12"));
  assert.ok(!logged.includes("09:34"));
});

test("rejoin scenario blocks same-owner agent at 10 without sending it a task", async () => {
  const result = await runRejoinAttack(() => {});

  assert.equal(result.blockedScore, 10);
  assert.equal(result.sameOwnerScore, 10);
  assert.equal(result.sameOwnerWasRun, false);
});

test("new-owner rejoin gets a fresh score and is tried", async () => {
  const result = await runRejoinAttack(() => {});

  assert.equal(result.newOwnerScoreBeforeWork, 30);
  assert.equal(result.newOwnerWasRun, true);
});

test("web flow checks stop flags before sending the next agent request", async () => {
  let stopped = false;
  const received: string[] = [];
  await assert.rejects(
    runWebFlow({
      stress: 4,
      note: "Private note for the test",
      currentTime: "10:00",
      timetable,
      isStopped: (agentId) => agentId === "all" && stopped,
      log: () => {},
      onReceive: (agentId) => received.push(agentId),
      onNetwork: () => {},
      delay: async () => {
        stopped = true;
      }
    }),
    WebStopError
  );

  assert.deepEqual(received, ["check-in-agent"]);
});

test("web logs never include the note and receipt uses sent field names", async () => {
  const note = "PRIVATE_NOTE_SHOULD_NEVER_BE_LOGGED";
  const logs: string[] = [];
  const receipts: ReturnType<typeof makePrivacyReceipt>[] = [];
  const fieldRequestReceipts: ReturnType<typeof makeFieldRequestReceipt>[] = [];
  await runWebFlow({
    stress: 4,
    note,
    currentTime: "10:00",
    timetable,
    isStopped: () => false,
    log: (line) => logs.push(line),
    onReceive: (agentId, input) => receipts.push(makePrivacyReceipt(agentId, input)),
    onFieldRequest: (agentId, requested, returned, denied) =>
      fieldRequestReceipts.push(
        makeFieldRequestReceipt(agentId, requested, returned, denied)
      ),
    onNetwork: () => {},
    delay: async () => {}
  });

  assert.ok(logs.every((line) => !line.includes(note)));
  assert.deepEqual(receipts[0].seen, ["stress", "note"]);
  assert.ok(receipts[1].notSeen.includes("note"));
  const refused = fieldRequestReceipts.find((entry) => entry.refused);
  assert.deepEqual(refused?.refused, ["note", "timetable", "teacher"]);
  assert.ok(logs.some((line) => line.includes("Privacy firewall refused")));
});

test("busy slot edits are validated and create free gaps", () => {
  const updated = timetableWithBusySlots(timetable, [
    { start: "10:00", end: "10:20" },
    { start: "10:40", end: "11:00" }
  ]);
  assert.deepEqual(
    updated.slots.map(({ start, end, status }) => `${start}-${end}:${status}`),
    [
      "10:00-10:20:busy",
      "10:20-10:40:free",
      "10:40-11:00:busy"
    ]
  );
  assert.throws(
    () => timetableWithBusySlots(timetable, [
      { start: "10:00", end: "10:40" },
      { start: "10:30", end: "10:50" }
    ]),
    /must not overlap/
  );
});

test("web flow reports no upcoming free slot when busy periods fill the day", async () => {
  const fullBusyDay = timetableWithBusySlots(timetable, [
    { start: "10:00", end: "11:00" }
  ]);

  await assert.rejects(
    runWebFlow({
      stress: 4,
      note: "",
      currentTime: "10:00",
      timetable: fullBusyDay,
      isStopped: () => false,
      log: () => {},
      onReceive: () => {},
      onNetwork: () => {},
      delay: async () => {}
    }),
    /No upcoming free slot/
  );
});

test("Gemini request sends only stress, free minutes, and approved activities", async () => {
  let sentBody: Record<string, unknown> | undefined;
  const logs: string[] = [];
  const chooser = createGeminiActivityChooser(
    (line) => logs.push(line),
    {
      apiKey: "test-secret",
      model: "test-model",
      fetchImpl: async (_url, init) => {
        sentBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(JSON.stringify({
          candidates: [{ content: { parts: [{ text: "shoulder-release" }] } }]
        }), { status: 200 });
      }
    }
  );

  const selected = await chooser(4, 10, activities);
  const content = sentBody?.contents as Array<{ parts: Array<{ text: string }> }>;
  const input = JSON.parse(content[0].parts[0].text) as Record<string, unknown>;
  assert.equal(selected, "shoulder-release");
  assert.deepEqual(Object.keys(input).sort(), ["activities", "freeMinutes", "stress"]);
  assert.ok(!JSON.stringify(sentBody).includes("test-secret"));
  assert.ok(logs.every((line) => !line.includes("test-secret")));
});

test("Gemini invalid id falls back without a real API call", async () => {
  const logs: string[] = [];
  const chooser = createGeminiActivityChooser(
    (line) => logs.push(line),
    {
      apiKey: "test-secret",
      model: "test-model",
      fetchImpl: async () => new Response(JSON.stringify({
        candidates: [{ content: { parts: [{ text: "not-an-activity" }] } }]
      }), { status: 200 })
    }
  );

  assert.equal(await chooser(4, 10, activities), null);
  assert.ok(logs.some((line) => line.includes("invalid activity id")));
  assert.ok(logs.every((line) => !line.includes("test-secret")));
});

test("network checker rejects Gemini activity that does not fit", async () => {
  const logs: string[] = [];
  const network = new AgentNetwork(timetable, "10:00", {
    log: (line) => logs.push(line),
    chooseActivityId: async () => "mindful-tea"
  });

  await assert.rejects(
    network.askBySkill("support", { stress: 4, freeMinutes: 3 }),
    /No unblocked support agent/
  );
  assert.ok(logs.some((line) => line.includes("support-agent rejected")));
  assert.ok(logs.some((line) => line.includes("needs 10 minutes but only 3")));
});

test("suggest another reuses the network and excludes the shown activity", async () => {
  let network: AgentNetwork | undefined;
  const received: Array<{ agentId: string; input: AgentInput }> = [];
  const first = await runWebFlow({
    stress: 4,
    note: "",
    currentTime: "10:00",
    timetable,
    isStopped: () => false,
    log: () => {},
    onReceive: (agentId, input) => received.push({ agentId, input }),
    onNetwork: (created) => {
      network = created;
    },
    delay: async () => {}
  });
  assert.ok(network);
  assert.ok(first.activity);
  const scoreAfterFirst = network.scoreFor("support-agent");
  const second = await runSupportStep({
    network,
    stress: 4,
    freeMinutes: first.freeSlot!.minutes,
    excludedActivityIds: [first.activity.id],
    isStopped: () => false,
    log: () => {}
  });

  assert.notEqual(second.activity.id, first.activity.id);
  assert.equal(network.scoreFor("support-agent"), (scoreAfterFirst ?? 0) + 5);
  const lastSupportInput = received.filter(({ agentId }) => agentId === "support-agent").at(-1)?.input;
  assert.ok(lastSupportInput);
  assert.deepEqual(Object.keys(lastSupportInput).sort(), ["freeMinutes", "stress"]);
});

test("stop during suggest another sends no agent request and keeps prior scores", async () => {
  let network: AgentNetwork | undefined;
  let stopped = false;
  let armStop = false;
  let receives = 0;
  const first = await runWebFlow({
    stress: 4,
    note: "",
    currentTime: "10:00",
    timetable,
    isStopped: (agentId) => agentId === "all" && stopped,
    log: () => {},
    onReceive: () => {
      receives += 1;
    },
    onNetwork: (created) => {
      network = created;
    },
    delay: async () => {
      if (armStop) stopped = true;
    }
  });
  assert.ok(network);
  assert.ok(first.activity);
  const receiveCountBefore = receives;
  const scoreBefore = network.scoreFor("support-agent");
  armStop = true;

  await assert.rejects(
    runSupportStep({
      network,
      stress: 4,
      freeMinutes: first.freeSlot!.minutes,
      excludedActivityIds: [first.activity.id],
      isStopped: (agentId) => agentId === "all" && stopped,
      log: () => {}
    }),
    WebStopError
  );
  assert.equal(receives, receiveCountBefore);
  assert.equal(network.scoreFor("support-agent"), scoreBefore);
});
