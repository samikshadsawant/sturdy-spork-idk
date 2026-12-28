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
const activityTextNote = document.querySelector("#activity-text-note");
const startExperienceButton = document.querySelector("#start-experience");
const suggestAnother = document.querySelector("#suggest-another");
const activeStep = document.querySelector("#active-step");
const activityFeedback = document.querySelector("#activity-feedback");
const experienceOverlay = document.querySelector("#experience-overlay");
const experienceKind = document.querySelector("#experience-kind");
const experienceTitle = document.querySelector("#experience-title");
const experienceCountdown = document.querySelector("#experience-countdown");
const breathingStage = document.querySelector("#breathing-stage");
const breathingOrb = document.querySelector("#breathing-orb");
const breathingCue = document.querySelector("#breathing-cue");
const musicStage = document.querySelector("#music-stage");
const musicToggle = document.querySelector("#music-toggle");
const musicVolume = document.querySelector("#music-volume");
const soundStatus = document.querySelector("#sound-status");
const focusStage = document.querySelector("#focus-stage");
const focusPrompt = document.querySelector("#focus-prompt");
const previousMain = document.querySelector("main");
let timetableLoaded = false;
let currentResult = null;
let currentRunStatus = "idle";
let experienceOpen = false;
let experienceMode = null;
let experienceTimer = null;
let experienceSecondsLeft = 0;
let experienceElapsed = 0;
let focusPrompts = [];
let focusPromptIndex = 0;
let lastFocusPromptAt = 0;
let audioContext = null;
let masterGain = null;
let musicPlaying = false;
let previousFocus = null;
let statePollTimer = null;
let statePollController = null;
const previousScores = new Map();
const experienceModes = {
  "slow-breathing": "breathing",
  "mindful-tea": "music",
  grounding: "focus",
  "calm-count": "focus"
};
const textActivityDescriptions = {
  "slow-breathing": "Breathe in comfortably and breathe out. There is no need to hold your breath.",
  "mindful-tea": "If you have a drink nearby, take a quiet pause and enjoy it at your own pace.",
  grounding: "Notice one thing around you, then gently bring your attention back to the room.",
  "calm-count": "Count slowly from one to five, then begin again whenever you like.",
  "shoulder-release": "Let your shoulders soften if that feels comfortable. No special steps are needed.",
  "quiet-stretch": "Try a gentle desk stretch if it feels comfortable. Skip any movement that does not feel right."
};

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
    const scorePanel = addText(card, "div", "", `score-badge ${scoreClass}`);
    addText(scorePanel, "span", `Score ${agent.score}`, "score-value");
    addText(scorePanel, "span", scoreLabel, "score-label");
    const scoreBar = document.createElement("progress");
    scoreBar.className = "score-bar";
    scoreBar.max = 100;
    scoreBar.value = Math.max(0, Math.min(100, agent.score));
    scoreBar.setAttribute("aria-label", `Score ${agent.score} out of 100`);
    scorePanel.append(scoreBar);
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
  if (experienceOpen || statePollController) return;
  const controller = new AbortController();
  statePollController = controller;
  try {
    const response = await fetch("/api/state", { signal: controller.signal });
    const state = await response.json();
    if (experienceOpen) return;
    renderAgents(state.agents);
    renderLogs(state.logs);
    receiptElement.replaceChildren();
    for (const entry of state.receipt) {
      const row = document.createElement("li");
      addText(row, "strong", entry.agentId, "receipt-agent");
      const saw = document.createElement("p");
      addText(saw, "strong", "Saw");
      saw.append(document.createTextNode(` ${entry.seen.join(", ") || "no fields"}`));
      row.append(saw);
      const didNotSee = document.createElement("p");
      addText(didNotSee, "strong", "Did not see");
      didNotSee.append(document.createTextNode(` ${entry.notSeen.join(", ") || "no other fields"}`));
      row.append(didNotSee);
      if (entry.refused?.length) {
        addText(row, "p", `Requested but refused: ${entry.refused.join(", ")}`, "receipt-refused");
      }
      receiptElement.append(row);
    }
    currentRunStatus = state.status;
    activeStep.textContent = state.status === "running" && state.activeStep
      ? `Active step: ${state.activeStep}.`
      : "";
    const result = state.result;
    activityDetails.hidden = !result;
    if (result) {
      currentResult = result;
      activityName.textContent = result.activityName;
      activityTime.textContent = `Next free time: ${result.freeSlot}.`;
      activityWhy.textContent =
        `Your stress level is ${result.stress} of 5. You have ${result.freeMinutes} free minutes; this activity takes ${result.activityMinutes} minutes.`;
      const canChoose = state.status === "completed";
      const noOtherOption = typeof state.notice === "string" &&
        state.notice.startsWith("No other activity fits");
      const hasExperience = Boolean(experienceModes[result.activityId]) && !noOtherOption;
      startExperienceButton.hidden = !hasExperience;
      startExperienceButton.disabled = !canChoose || experienceOpen;
      activityTextNote.hidden = hasExperience;
      activityTextNote.textContent =
        textActivityDescriptions[result.activityId] || "Take this short pause at your own pace.";
      suggestAnother.disabled = !canChoose || noOtherOption;
      message.textContent = "";
    } else if (state.status === "running") {
      currentResult = null;
      startExperienceButton.hidden = true;
      activityTextNote.hidden = true;
      suggestAnother.disabled = true;
      message.textContent = "Working…";
    } else if (state.status === "safety-stopped") {
      currentResult = null;
      startExperienceButton.hidden = true;
      activityTextNote.hidden = true;
      suggestAnother.disabled = true;
      message.textContent = "The safety check stopped this request.";
    } else if (state.status === "error") {
      currentResult = null;
      startExperienceButton.hidden = true;
      activityTextNote.hidden = true;
      suggestAnother.disabled = true;
      message.textContent = state.error || "Request could not be completed.";
    } else if (state.status === "stopped") {
      currentResult = null;
      startExperienceButton.hidden = true;
      activityTextNote.hidden = true;
      suggestAnother.disabled = true;
      message.textContent = "The request was stopped.";
    } else {
      currentResult = null;
      startExperienceButton.hidden = true;
      activityTextNote.hidden = true;
      suggestAnother.disabled = true;
      message.textContent = "Your suggested activity and free time will appear here.";
    }
    activityFeedback.textContent = state.notice || "";
  } catch (error) {
    if (error.name === "AbortError") return;
    message.textContent = "Could not load the current page state.";
  } finally {
    if (statePollController === controller) statePollController = null;
  }
}

function formatCountdown(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = seconds % 60;
  return `${minutes}:${String(remainingSeconds).padStart(2, "0")} remaining`;
}

function updateBreathingPhase() {
  const breatheIn = Math.floor(experienceElapsed / 4) % 2 === 0;
  breathingCue.textContent = breatheIn ? "Breathe in" : "Breathe out";
  breathingOrb.classList.toggle("is-breathing-in", breatheIn);
  breathingOrb.classList.toggle("is-breathing-out", !breatheIn);
}

function updateFocusPrompt() {
  focusPrompt.textContent = focusPrompts[focusPromptIndex] || "";
}

function tickExperience() {
  experienceElapsed += 1;
  experienceSecondsLeft -= 1;
  experienceCountdown.textContent = formatCountdown(experienceSecondsLeft);

  if (experienceMode === "breathing" && experienceElapsed % 4 === 0) {
    updateBreathingPhase();
  }
  if (experienceMode === "focus" && experienceElapsed - lastFocusPromptAt >= 12) {
    focusPromptIndex = Math.min(focusPromptIndex + 1, focusPrompts.length - 1);
    lastFocusPromptAt = experienceElapsed;
    updateFocusPrompt();
  }
  if (experienceSecondsLeft <= 0) {
    closeExperience("Your activity time is complete.");
  }
}

function stopAmbientSound() {
  const context = audioContext;
  audioContext = null;
  masterGain = null;
  musicPlaying = false;
  musicToggle.textContent = "Play ambient sound";
  if (!context || context.state === "closed") return;
  context.close().catch((error) => {
    activityFeedback.textContent = `Audio could not close cleanly: ${error.message}`;
  });
}

function createAmbientSound() {
  if (!window.AudioContext) {
    soundStatus.textContent = "Ambient sound is not available in this browser.";
    return false;
  }

  const context = new window.AudioContext();
  const master = context.createGain();
  master.gain.value = Number(musicVolume.value) / 100 * 0.5;
  master.connect(context.destination);

  for (const frequency of [174.61, 220]) {
    const tone = context.createOscillator();
    tone.type = "sine";
    tone.frequency.value = frequency;
    const voice = context.createGain();
    voice.gain.value = 0.045;
    tone.connect(voice);
    voice.connect(master);
    tone.start();

    const drift = context.createOscillator();
    drift.frequency.value = 0.07;
    const depth = context.createGain();
    depth.gain.value = 1.5;
    drift.connect(depth);
    depth.connect(tone.detune);
    drift.start();
  }

  audioContext = context;
  masterGain = master;
  return true;
}

async function toggleAmbientSound() {
  if (!experienceOpen || experienceMode !== "music") return;
  try {
    if (!audioContext && !createAmbientSound()) return;
    const context = audioContext;
    if (!context) return;
    if (musicPlaying) {
      if (context.state === "running") await context.suspend();
      musicPlaying = false;
    } else {
      if (context.state !== "running") await context.resume();
      if (context.state !== "running") {
        soundStatus.textContent = "Audio playback could not start in this browser.";
        return;
      }
      musicPlaying = true;
    }
    if (!experienceOpen || audioContext !== context) return;
    musicToggle.textContent = musicPlaying ? "Pause sound" : "Play ambient sound";
    soundStatus.textContent = musicPlaying ? "Ambient sound is playing." : "Sound is paused.";
  } catch (error) {
    soundStatus.textContent = `Sound could not start: ${error.message}`;
  }
}

function startExperience() {
  if (!currentResult || experienceOpen) return;
  const mode = experienceModes[currentResult.activityId];
  const minutes = Math.min(
    Number(currentResult.activityMinutes),
    Number(currentResult.freeMinutes)
  );
  if (!mode || !Number.isFinite(minutes) || minutes <= 0) {
    activityFeedback.textContent = "This suggestion is available as a short text activity.";
    return;
  }

  previousFocus = document.activeElement;
  experienceOpen = true;
  experienceMode = mode;
  experienceSecondsLeft = Math.floor(minutes * 60);
  experienceElapsed = 0;
  experienceCountdown.textContent = formatCountdown(experienceSecondsLeft);
  experienceKind.textContent = mode === "breathing"
    ? "BREATHING"
    : mode === "music"
      ? "QUIET AMBIENT SOUND"
      : "SOFT FOCUS RESET";
  experienceTitle.textContent = currentResult.activityName;

  breathingStage.hidden = mode !== "breathing";
  musicStage.hidden = mode !== "music";
  focusStage.hidden = mode !== "focus";
  if (mode === "breathing") {
    breathingOrb.classList.remove("is-breathing-in", "is-breathing-out");
    updateBreathingPhase();
  }
  if (mode === "music") {
    soundStatus.textContent = "Sound is off. Press play whenever you are ready.";
    musicToggle.textContent = "Play ambient sound";
  }
  if (mode === "focus") {
    focusPrompts = currentResult.activityId === "grounding"
      ? [
          "Notice one color you can see.",
          "Notice where your body is supported.",
          "Listen for one nearby sound, or enjoy the quiet.",
          "Notice a scent, or simply the feeling of the air.",
          "Notice a taste, or let your jaw soften."
        ]
      : [
          "Choose a simple shape in the room.",
          "Count slowly from one to five.",
          "Let your eyes rest on a color.",
          "Count back from five to one at your own pace."
        ];
    focusPromptIndex = 0;
    lastFocusPromptAt = 0;
    updateFocusPrompt();
  }

  experienceOverlay.hidden = false;
  previousMain.inert = true;
  document.body.classList.add("experience-open");
  statePollController?.abort();
  statePollController = null;
  if (statePollTimer !== null) {
    clearInterval(statePollTimer);
    statePollTimer = null;
  }
  experienceTimer = setInterval(tickExperience, 1000);
  document.querySelector("#experience-end").focus();
}

function closeExperience(messageText = "") {
  if (!experienceOpen) return;
  experienceOpen = false;
  experienceMode = null;
  if (experienceTimer !== null) {
    clearInterval(experienceTimer);
    experienceTimer = null;
  }
  stopAmbientSound();
  experienceOverlay.hidden = true;
  previousMain.inert = false;
  document.body.classList.remove("experience-open");
  focusPrompts = [];
  if (messageText) activityFeedback.textContent = messageText;
  if (previousFocus?.isConnected) previousFocus.focus();
  if (statePollTimer === null) {
    statePollTimer = setInterval(refresh, 400);
  }
}

function nextFocusPrompt() {
  if (!experienceOpen || experienceMode !== "focus") return;
  focusPromptIndex = (focusPromptIndex + 1) % focusPrompts.length;
  lastFocusPromptAt = experienceElapsed;
  updateFocusPrompt();
}

async function stopAllRequests() {
  const wasExperienceOpen = experienceOpen;
  closeExperience();
  if (wasExperienceOpen && currentRunStatus !== "running") return;
  try {
    await post("/api/stop", { agentId: "all" });
    await refresh();
  } catch (error) {
    message.textContent = error.message;
  }
}

async function deleteCurrentData() {
  closeExperience();
  try {
    await post("/api/delete");
    noteField.value = "";
    message.textContent = "Current request data deleted.";
    await refresh();
  } catch (error) {
    message.textContent = error.message;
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

startExperienceButton.addEventListener("click", startExperience);
document.querySelector("#experience-end").addEventListener("click", () => {
  closeExperience("You ended this activity.");
});
document.querySelector("#experience-stop-all").addEventListener("click", stopAllRequests);
document.querySelector("#experience-delete-data").addEventListener("click", deleteCurrentData);
document.querySelector("#next-prompt").addEventListener("click", nextFocusPrompt);
musicToggle.addEventListener("click", toggleAmbientSound);
musicVolume.addEventListener("input", () => {
  if (masterGain && audioContext) {
    masterGain.gain.setTargetAtTime(
      Number(musicVolume.value) / 100 * 0.5,
      audioContext.currentTime,
      0.4
    );
  }
});

document.addEventListener("keydown", (event) => {
  if (!experienceOpen) return;
  if (event.key === "Escape") {
    event.preventDefault();
    closeExperience("You ended this activity.");
    return;
  }
  if (event.key !== "Tab") return;
  const focusable = [...experienceOverlay.querySelectorAll("button, input")]
    .filter((element) => !element.disabled && !element.closest("[hidden]"));
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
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

document.querySelector("#stop-all").addEventListener("click", stopAllRequests);

document.querySelector("#resume").addEventListener("click", async () => {
  try {
    await post("/api/resume");
    message.textContent = "Resuming.";
  } catch (error) {
    message.textContent = error.message;
  }
});

document.querySelector("#delete-data").addEventListener("click", deleteCurrentData);

statePollTimer = setInterval(refresh, 400);
refresh();
if (!timetableLoaded) loadTimetable();
