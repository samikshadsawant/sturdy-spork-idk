const form = document.querySelector("#request-form");
const noteField = document.querySelector("#note");
const message = document.querySelector("#message");
const agentsElement = document.querySelector("#agents");
const logsElement = document.querySelector("#logs");
const receiptElement = document.querySelector("#receipt");
const timetableForm = document.querySelector("#timetable-form");
const busySlotsElement = document.querySelector("#busy-slots");
const scheduleMessage = document.querySelector("#schedule-message");
const activityDetails = document.querySelector("#activity-details");
const activityName = document.querySelector("#activity-name");
const activityTime = document.querySelector("#activity-time");
const activityWhy = document.querySelector("#activity-why");
const confirmActivity = document.querySelector("#confirm-activity");
const suggestAnother = document.querySelector("#suggest-another");
const activeStep = document.querySelector("#active-step");
const activityFeedback = document.querySelector("#activity-feedback");
let timetableLoaded = false;
let confirmedActivityId = null;
let displayedActivityId = null;
const previousScores = new Map();

function updateStressChoice(value) {
  document.querySelector("#stress").value = value;
  for (const button of document.querySelectorAll("[data-stress]")) {
    const selected = button.dataset.stress === value;
    button.classList.toggle("is-selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  }
}

async function post(path, body = {}) {
  const response = await fetch(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok) {
    throw new Error(result.error || "Request failed.");
  }
  return result;
}

function addText(parent, tag, text, className) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (className) element.className = className;
  parent.append(element);
  return element;
}

function renderAgents(agents) {
  agentsElement.replaceChildren();
  for (const agent of agents) {
    const card = document.createElement("article");
    card.className = "agent";
    const previousScore = previousScores.get(agent.id);
    if (previousScore !== undefined && agent.score < previousScore) {
      card.classList.add("score-dropped");
      setTimeout(() => card.classList.remove("score-dropped"), 1200);
    }
    previousScores.set(agent.id, agent.score);
    addText(card, "h3", agent.id);
    addText(card, "p", `Skill: ${agent.skill}`);
    addText(card, "p", `Owner: ${agent.owner}`);
    addText(card, "p", `Allowed fields: ${agent.allowedFields.join(", ")}`);
    const scoreClass = agent.score < 20
      ? "score-red"
      : agent.score < 30
        ? "score-amber"
        : "score-green";
    const scoreLabel = agent.score < 20
      ? "Blocked score"
      : agent.score < 30
        ? "Needs care"
        : "Healthy score";
    addText(card, "span", `Score ${agent.score} · ${scoreLabel}`, `score-badge ${scoreClass}`);
    const statusText = agent.status === "blocked"
      ? "Blocked"
      : agent.status === "stopped"
        ? "Stopped"
        : "Active";
    addText(card, "span", statusText, `status ${agent.status}`);
    const stop = addText(card, "button", `Stop ${agent.id}`);
    stop.type = "button";
    stop.addEventListener("click", async () => {
      try {
        await post("/api/stop", { agentId: agent.id });
      } catch (error) {
        message.textContent = error.message;
      }
    });
    agentsElement.append(card);
  }
}

for (const button of document.querySelectorAll("[data-stress]")) {
  button.addEventListener("click", () => updateStressChoice(button.dataset.stress));
}

function renderList(element, items, renderItem) {
  element.replaceChildren();
  for (const item of items) {
    const row = document.createElement("li");
    row.textContent = renderItem(item);
    element.append(row);
  }
}

function formatLog(message) {
  if (message.startsWith("Network -> ")) return null;
  const supportChoice = /^Support choice: (.+?) \(score (\d+); (.+)\)\.$/.exec(message);
  if (supportChoice) {
    const reason = supportChoice[3].includes("registered first")
      ? "score tied for highest and it was registered first"
      : "it had the highest remaining score";
    return `Chose ${supportChoice[1]}: ${reason} (${supportChoice[2]}).`;
  }
  const agentChoice = /^Agent choice: (.+?) \(registered for requested skill "(.+?)"\)\.$/.exec(message);
  if (agentChoice) return `Chose ${agentChoice[1]} for the ${agentChoice[2]} step.`;
  const rejected = /^(.+?) rejected: (.+) Score (\d+) -> (-?\d+)(; blocked \(below 20\))?\.$/.exec(message);
  if (rejected) {
    return `${rejected[1]} was rejected: ${rejected[2]} Score ${rejected[3]} to ${rejected[4]}${rejected[5] ? ", now blocked" : ""}.`;
  }
  const accepted = /^(.+?) accepted: checks passed; score (\d+) -> (\d+)\.$/.exec(message);
  if (accepted) return `${accepted[1]} passed the activity checks. Score ${accepted[2]} to ${accepted[3]}.`;
  if (message.startsWith("Step 1:")) return "Checking the note for danger words.";
  if (message.startsWith("Step 2:")) return "Check-in is looking for the next free time.";
  if (message.startsWith("Step 4:")) return "Support is looking for a fitting activity.";
  return message;
}

function renderLogs(items) {
  logsElement.replaceChildren();
  const visible = items.map(formatLog).filter(Boolean);
  visible.forEach((line, index) => {
    const row = document.createElement("li");
    row.textContent = line;
    if (index === visible.length - 1) row.classList.add("newest");
    logsElement.append(row);
  });
}

function addBusySlotRow(slot = { start: "", end: "" }) {
  const row = document.createElement("div");
  row.className = "busy-slot-row";
  for (const [label, value] of [["Start", slot.start], ["End", slot.end]]) {
    const wrapper = document.createElement("label");
    wrapper.textContent = label;
    const input = document.createElement("input");
    input.type = "time";
    input.required = true;
    input.value = value;
    input.dataset.slotTime = label.toLowerCase();
    wrapper.append(input);
    row.append(wrapper);
  }
  const remove = addText(row, "button", "Remove");
  remove.type = "button";
  remove.addEventListener("click", () => row.remove());
  busySlotsElement.append(row);
}

async function loadTimetable() {
  try {
    const response = await fetch("/api/timetable");
    const data = await response.json();
    document.querySelector("#schedule-day").textContent =
      `${data.teacher}'s day: ${data.dayStart}–${data.dayEnd}`;
    busySlotsElement.replaceChildren();
    for (const slot of data.busySlots) addBusySlotRow(slot);
    timetableLoaded = true;
  } catch {
    scheduleMessage.textContent = "Could not load the sample timetable.";
  }
}

async function refresh() {
  try {
    const response = await fetch("/api/state");
    const state = await response.json();
    renderAgents(state.agents);
    renderLogs(state.logs);
    renderList(
      receiptElement,
      state.receipt,
      (entry) =>
        `${entry.agentId}: saw ${entry.seen.join(", ") || "no fields"}; did not see ${entry.notSeen.join(", ") || "no other fields"}`
    );
    activeStep.textContent = state.status === "running" && state.activeStep
      ? `Active step: ${state.activeStep}.`
      : "";
    const result = state.result;
    activityDetails.hidden = !result;
    if (result) {
      activityName.textContent = result.activityName;
      activityTime.textContent = `Next free time: ${result.freeSlot}.`;
      activityWhy.textContent =
        `Your stress level is ${result.stress} of 5. You have ${result.freeMinutes} free minutes; this activity takes ${result.activityMinutes} minutes.`;
      if (displayedActivityId !== result.activityId) {
        displayedActivityId = result.activityId;
        confirmedActivityId = null;
      }
      const canChoose = state.status === "completed";
      confirmActivity.disabled = !canChoose || confirmedActivityId === result.activityId;
      suggestAnother.disabled = !canChoose;
      confirmActivity.textContent =
        confirmedActivityId === result.activityId ? "Confirmed" : "Yes, I'll try it";
      message.textContent = "";
    } else if (state.status === "running") {
      message.textContent = "Working…";
    } else if (state.status === "safety-stopped") {
      message.textContent = "The safety check stopped this request.";
    } else if (state.status === "error") {
      message.textContent = state.error || "Request could not be completed.";
    } else if (state.status === "stopped") {
      message.textContent = "The request was stopped.";
    } else {
      message.textContent = "Your suggested activity and free time will appear here.";
    }
    activityFeedback.textContent = state.notice ||
      (confirmedActivityId === result?.activityId
        ? "Confirmed on screen only. Nothing was sent to an agent."
        : "");
  } catch {
    message.textContent = "Could not load the current page state.";
  }
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  message.textContent = "Starting request…";
  try {
    await post("/api/start", {
      stress: Number(document.querySelector("#stress").value),
      note: noteField.value,
      timeOverride: document.querySelector("#time-override").value
    });
    await refresh();
  } catch (error) {
    message.textContent = error.message;
  }
});

confirmActivity.addEventListener("click", () => {
  if (!displayedActivityId || confirmedActivityId === displayedActivityId) return;
  confirmedActivityId = displayedActivityId;
  confirmActivity.disabled = true;
  confirmActivity.textContent = "Confirmed";
  activityFeedback.textContent = "Confirmed on screen only. Nothing was sent to an agent.";
});

suggestAnother.addEventListener("click", async () => {
  suggestAnother.disabled = true;
  activityFeedback.textContent = "Asking support for another activity…";
  try {
    await post("/api/suggest");
    await refresh();
  } catch (error) {
    activityFeedback.textContent = error.message;
    suggestAnother.disabled = false;
  }
});

document.querySelector("#add-busy-slot").addEventListener("click", () => {
  addBusySlotRow();
});

timetableForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const busySlots = [...busySlotsElement.querySelectorAll(".busy-slot-row")].map((row) => ({
    start: row.querySelector('[data-slot-time="start"]').value,
    end: row.querySelector('[data-slot-time="end"]').value
  }));
  scheduleMessage.textContent = "Saving…";
  try {
    await post("/api/timetable", { busySlots });
    scheduleMessage.textContent = "Busy times saved. Free periods were recalculated.";
  } catch (error) {
    scheduleMessage.textContent = error.message;
  }
});

document.querySelector("#stop-all").addEventListener("click", async () => {
  try {
    await post("/api/stop", { agentId: "all" });
  } catch (error) {
    message.textContent = error.message;
  }
});

document.querySelector("#resume").addEventListener("click", async () => {
  try {
    await post("/api/resume");
    message.textContent = "Resuming.";
  } catch (error) {
    message.textContent = error.message;
  }
});

document.querySelector("#delete-data").addEventListener("click", async () => {
  try {
    await post("/api/delete");
    noteField.value = "";
    message.textContent = "Current request data deleted.";
    await refresh();
  } catch (error) {
    message.textContent = error.message;
  }
});

setInterval(refresh, 400);
refresh();
if (!timetableLoaded) loadTimetable();
