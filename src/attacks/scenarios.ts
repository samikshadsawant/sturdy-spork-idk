import { runCarelessSupport } from "../agents/careless-support.js";
import {
  publicKey as impostorPublicKey,
  runSignedImpostor
} from "../agents/impostor.js";
import { AgentNetwork, type AgentRunner } from "../network.js";
import { createAgentIdentity } from "../signing.js";
import type { AgentRegistryEntry, } from "../registry.js";
import type { AgentLogHandler, Timetable } from "../types.js";

const timetable: Timetable = {
  teacher: "Attack Test Teacher",
  slots: [{ start: "10:00", end: "10:30", status: "free" }]
};

const stress = 4;
const freeMinutes = 5;

export async function runImpersonationAttack(
  log: AgentLogHandler = console.log
) {
  log('Attacker tried: register "impostor-agent" and sign a reply claiming to be "support".');
  const network = new AgentNetwork(timetable, "10:00", { log });
  const impostor: AgentRegistryEntry = {
    id: "impostor-agent",
    owner: "impostor-owner",
    skill: "support",
    allowedFields: ["stress", "freeMinutes"],
    publicKey: impostorPublicKey
  };
  const runner: AgentRunner = (input, _network, task) =>
    runSignedImpostor(input, task);
  network.registerAgent(impostor, runner, "support-agent");

  const attackerScoreBefore = network.scoreFor(impostor.id)!;
  const realSupportScoreBefore = network.scoreFor("support-agent")!;
  const selection = await network.askBySkill("support", { stress, freeMinutes }) as {
    agentId: string;
  };
  const attackerScoreAfter = network.scoreFor(impostor.id)!;
  const realSupportScoreAfter = network.scoreFor("support-agent")!;

  log(
    `Network response: rejected the claim using the impostor connection identity; used ${selection.agentId}.`
  );
  log(`Impostor score: ${attackerScoreBefore} -> ${attackerScoreAfter}.`);
  log(`Real support score (not penalised): ${realSupportScoreBefore} -> ${realSupportScoreAfter}.`);
  return {
    attackerScoreBefore,
    attackerScoreAfter,
    realSupportScoreBefore,
    realSupportScoreAfter,
    selectedAgentId: selection.agentId
  };
}

export function runFakeReviewsAttack(log: AgentLogHandler = console.log) {
  log("Attacker tried: create three accounts and send the bad agent a 5-star review from each.");
  const network = new AgentNetwork(timetable, "10:00", { log });
  const attackerId = "careless-support-agent";
  const attackerScoreBefore = network.scoreFor(attackerId)!;
  let rejectedReviews = 0;

  for (let index = 1; index <= 3; index += 1) {
    if (!network.submitReview(attackerId, `fake-reviewer-${index}`, 5)) {
      rejectedReviews += 1;
    }
  }

  const attackerScoreAfter = network.scoreFor(attackerId)!;
  log(
    `Network response: rejected ${rejectedReviews} reviews; scores only change after checked work.`
  );
  log(`Bad agent score: ${attackerScoreBefore} -> ${attackerScoreAfter}.`);
  return { attackerScoreBefore, attackerScoreAfter, rejectedReviews };
}

export async function runBadWorkAttack(log: AgentLogHandler = console.log) {
  log("Attacker tried: accept a 5-minute task and return a 6-minute activity.");
  const network = new AgentNetwork(timetable, "10:00", { log });
  const attackerId = "careless-support-agent";
  const attackerScoreBefore = network.scoreFor(attackerId)!;
  const selection = await network.askBySkill("support", { stress, freeMinutes }) as {
    agentId: string;
  };
  const attackerScoreAfter = network.scoreFor(attackerId)!;

  log(`Network response: rejected the long activity and used ${selection.agentId}.`);
  log(`Careless agent score: ${attackerScoreBefore} -> ${attackerScoreAfter}.`);
  return { attackerScoreBefore, attackerScoreAfter, selectedAgentId: selection.agentId };
}

export async function runRejoinAttack(log: AgentLogHandler = console.log) {
  log("Attacker tried: after being blocked, register again under a new agent name.");
  const network = new AgentNetwork(timetable, "10:00", { log });
  await network.askBySkill("support", { stress, freeMinutes });

  const oldId = "careless-support-agent";
  const oldScore = network.scoreFor(oldId)!;
  const identity = createAgentIdentity();
  const rejoinedId = "careless-support-rejoined";
  const rejoined: AgentRegistryEntry = {
    id: rejoinedId,
    owner: "careless-demo-owner",
    skill: "support",
    allowedFields: ["stress", "freeMinutes"],
    publicKey: identity.publicKey
  };
  const runner: AgentRunner = (input, _network, task) =>
    identity.signReply({ ...task, payload: runCarelessSupport(input) });
  network.registerAgent(rejoined, runner);
  const rejoinedScore = network.scoreFor(rejoinedId)!;
  const rejoinWorked = oldScore < 20 && rejoinedScore >= 20;

  log(
    `Network response: ${rejoinWorked ? "accepted the new name with a fresh score" : "kept the new name blocked"}.`
  );
  log(`Old blocked name score: ${oldScore}; new name score: ${rejoinedScore}.`);
  log(
    rejoinWorked
      ? "Result: rejoin bypass works; the same owner can retry under a new ID."
      : "Result: rejoin bypass did not work."
  );
  return { oldScore, rejoinedScore, rejoinWorked };
}
