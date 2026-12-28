const form = document.querySelector("#request-form");
const noteField = document.querySelector("#note");
const message = document.querySelector("#message");
const agentsElement = document.querySelector("#agents");
const logsElement = document.querySelector("#logs");
const receiptElement = document.querySelector("#receipt");
const timetableForm = document.querySelector("#timetable-form");
const busySlotsElement = document.querySelector("#busy-slots");
const scheduleMessage = document.querySelector("#schedule-message");
let timetableLoaded = false;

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
    addText(card, "h3", agent.id);
    addText(card, "p", `Skill: ${agent.skill}`);
    addText(card, "p", `Owner: ${agent.owner}`);
    addText(card, "p", `Allowed fields: ${agent.allowedFields.join(", ")}`);
    addText(card, "p", `Score: ${agent.score}`);
    addText(card, "span", agent.status, `status ${agent.status}`);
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

function renderList(element, items, renderItem) {
  element.replaceChildren();
  for (const item of items) {
    const row = document.createElement("li");
    row.textContent = renderItem(item);
    element.append(row);
  }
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
    renderList(logsElement, state.logs, (entry) => entry);
    renderList(
      receiptElement,
      state.receipt,
      (entry) =>
        `${entry.agentId}: saw ${entry.seen.join(", ") || "no fields"}; did not see ${entry.notSeen.join(", ") || "no other fields"}`
    );
    if (state.result) {
      message.textContent = `Next free time: ${state.result.freeSlot}. Activity: ${state.result.activity}.`;
    } else if (state.status === "running") {
      message.textContent = "Working… You can stop an agent or stop all.";
    } else if (state.status === "safety-stopped") {
      message.textContent = "The safety check stopped this request.";
    } else if (state.status === "error") {
      message.textContent = state.error || "Request could not be completed.";
    }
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
