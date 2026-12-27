const form = document.querySelector("#request-form");
const noteField = document.querySelector("#note");
const message = document.querySelector("#message");
const agentsElement = document.querySelector("#agents");
const logsElement = document.querySelector("#logs");
const receiptElement = document.querySelector("#receipt");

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
      note: noteField.value
    });
    await refresh();
  } catch (error) {
    message.textContent = error.message;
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
