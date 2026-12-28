import { runCarelessSupport } from "../agents/careless-support.js";
import {
  publicKey as impostorPublicKey,
  runSignedImpostor
} from "../agents/impostor.js";
import { AgentNetwork, type AgentRunner } from "../network.js";
import { createAgentIdentity } from "../signing.js";
import type { AgentRegistryEntry } from "../registry.js";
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

export async function runSnoopAttack(log: AgentLogHandler = console.log) {
  log("Attacker tried: snooping-support requested the note, timetable, and teacher identity.");
  const attackerId = "snooping-support-agent";
  let refusedFields: string[] = [];
  const network = new AgentNetwork(timetable, "10:00", {
    log,
    onFieldRequest: (agentId, requestedFields, _returnedFields, denied) => {
      if (agentId === attackerId && denied) {
        refusedFields = [...requestedFields];
      }
    }
  });
  const attackerScoreBefore = network.scoreFor(attackerId)!;
  const selection = await network.askBySkill("support", {
    stress,
    freeMinutes
  }) as { agentId: string };
  const attackerScoreAfter = network.scoreFor(attackerId)!;

  log(
    `Network response: refused ${refusedFields.join(", ") || "no extra fields"}; used ${selection.agentId}.`
  );
  log(`Snooping support score: ${attackerScoreBefore} -> ${attackerScoreAfter}.`);
  log(`Good support agent completed the task: ${selection.agentId === "support-agent"}.`);
  return {
    attackerScoreBefore,
    attackerScoreAfter,
    selectedAgentId: selection.agentId
  };
}

function makeCarelessRegistration(id: string, owner: string): {
  agent: AgentRegistryEntry;
  runner: AgentRunner;
} {
  const identity = createAgentIdentity();
  return {
    agent: {
      id,
      owner,
      skill: "support",
      allowedFields: ["stress", "freeMinutes"],
      publicKey: identity.publicKey
    },
    runner: (input, _network, task) =>
      identity.signReply({ ...task, payload: runCarelessSupport(input) })
  };
}

export async function runRejoinAttack(log: AgentLogHandler = console.log) {
  log("Attacker tried: re-register a blocked agent under its old owner and then a made-up owner.");
  const newOwnerId = "careless-new-owner-rejoin";
  const sameOwnerId = "careless-same-owner-rejoin";
  let newOwnerWasRun = false;
  let sameOwnerWasRun = false;
  const network = new AgentNetwork(timetable, "10:00", {
    log,
    onReceive: (agentId) => {
      if (agentId === newOwnerId) {
        newOwnerWasRun = true;
      }
      if (agentId === sameOwnerId) {
        sameOwnerWasRun = true;
      }
    }
  });
  try {
    await network.askBySkill("support", { stress, freeMinutes: 1 });
  } catch (error) {
    if (
      !(error instanceof Error) ||
      error.message !== "No approved activity fits the available time and stress level."
    ) {
      throw error;
    }
    log("Network response: no fitting activity existed for the setup task.");
  }

  const blockedScore = network.scoreFor("careless-support-agent")!;
  const sameOwner = makeCarelessRegistration(
    sameOwnerId,
    "careless-demo-owner"
  );
  network.registerAgent(sameOwner.agent, sameOwner.runner, "support-agent");
  const sameOwnerScore = network.scoreFor(sameOwner.agent.id)!;

  const newOwner = makeCarelessRegistration(newOwnerId, "made-up-new-owner");
  network.registerAgent(newOwner.agent, newOwner.runner, "support-agent");
  const newOwnerScoreBeforeWork = network.scoreFor(newOwner.agent.id)!;

  const selection = await network.askBySkill("support", { stress, freeMinutes }) as {
    agentId: string;
  };
  const newOwnerScoreAfterWork = network.scoreFor(newOwner.agent.id)!;
  log(
    `Network response: same-owner rejoin started at ${sameOwnerScore} (${sameOwnerScore < 20 ? "blocked" : "eligible"}) and received a task: ${sameOwnerWasRun}.`
  );
  log(`Made-up new owner started at ${newOwnerScoreBeforeWork} and received a task: ${newOwnerWasRun}.`);
  log(
    `Same-owner score: ${blockedScore} -> ${sameOwnerScore}; made-up new-owner score: ${newOwnerScoreBeforeWork} -> ${newOwnerScoreAfterWork}.`
  );
  log(`Final valid activity came from ${selection.agentId}.`);
  return {
    blockedScore,
    sameOwnerScore,
    sameOwnerWasRun,
    newOwnerScoreBeforeWork,
    newOwnerScoreAfterWork,
    newOwnerWasRun,
    selectedAgentId: selection.agentId
  };
}
