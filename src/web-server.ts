import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { runWebFlow, makePrivacyReceipt, registryForPage, WebStopError } from "./web-flow.js";
import { AgentNetwork } from "./network.js";
import { registry } from "./registry.js";
import {
  extractBusySlots,
  isClockTime,
  timetableWithBusySlots,
  type BusySlotInput
} from "./schedule-data.js";
import type { PrivacyReceipt } from "./web-flow.js";
import type { Timetable } from "./types.js";
import { createGeminiActivityChooser } from "./gemini.js";

interface PageRun {
  logs: string[];
  receipt: PrivacyReceipt[];
  stoppedAgents: Set<string>;
  stopAll: boolean;
  status: "running" | "stopped" | "completed" | "safety-stopped" | "error";
  stress: number;
  note: string | null;
  currentTime: string;
  error?: string;
  result?: { freeSlot: string; activity: string } | null;
  network?: AgentNetwork;
  activeAgent?: string;
  deleted: boolean;
}

const webRoot = new URL("../web/", import.meta.url);
const timetableUrl = new URL("../data/timetable.json", import.meta.url);
const sampleTimetable = JSON.parse(await readFile(fileURLToPath(timetableUrl), "utf8")) as Timetable;
let timetable = sampleTimetable;
let currentRun: PageRun | null = null;

function currentClockTime(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

function sendJson(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(value));
}

async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  let text = "";
  for await (const chunk of request) {
    text += chunk.toString();
    if (text.length > 10_000) {
      throw new Error("Request body is too large.");
    }
  }
  const parsed: unknown = JSON.parse(text || "{}");
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Expected a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

function appendLog(run: PageRun, message: string): void {
  if (run.deleted || currentRun !== run) {
    return;
  }
  run.logs.push(message);
  if (run.logs.length > 300) {
    run.logs.shift();
  }
}

function stopRequested(run: PageRun, agentId?: string): boolean {
  return (
    run.stopAll ||
    (agentId !== undefined && run.stoppedAgents.has(agentId))
  );
}

async function processRun(run: PageRun): Promise<void> {
  const note = run.note ?? "";
  run.status = "running";
  try {
    const result = await runWebFlow({
      stress: run.stress,
      note,
      currentTime: run.currentTime,
      timetable,
      chooseActivityId: createGeminiActivityChooser((message) => appendLog(run, message)),
      isStopped: (agentId) => stopRequested(run, agentId),
      log: (message) => appendLog(run, message),
      onReceive: (agentId, input) => {
        run.activeAgent = agentId;
        const receipt = makePrivacyReceipt(agentId, input);
        run.receipt.push(receipt);
        appendLog(
          run,
          `${agentId} received fields: ${receipt.seen.join(", ") || "none"}.`
        );
      },
      onNetwork: (network) => {
        run.network = network;
      }
    });

    if (run.deleted || currentRun !== run) {
      return;
    }
    if (result.stopped) {
      run.status = "safety-stopped";
      run.note = null;
      run.result = null;
      return;
    }
    if (stopRequested(run, run.activeAgent)) {
      throw new WebStopError("Request stopped before showing a result.");
    }
    run.status = "completed";
    run.result = {
      freeSlot: `${result.freeSlot?.start}-${result.freeSlot?.end}`,
      activity: `${result.activity?.name} (${result.activity?.minutes} minutes)`
    };
    run.note = null;
  } catch (error) {
    if (run.deleted || currentRun !== run) {
      return;
    }
    if (error instanceof WebStopError) {
      run.status = "stopped";
      appendLog(run, "Request stopped before the next step or result.");
    } else {
      run.status = "error";
      run.error =
        error instanceof Error && error.message.includes("No upcoming free slot")
          ? "No free time remains today. Edit the busy slots or check the selected time."
          : "Request could not be completed.";
      run.note = null;
      appendLog(run, run.error);
    }
  } finally {
    run.activeAgent = undefined;
  }
}

function stateSnapshot(): unknown {
  const run = currentRun;
  const agents = registryForPage().map((agent) => {
    const score = run?.network?.scoreFor(agent.id) ?? 30;
    const status = run?.stopAll || run?.stoppedAgents.has(agent.id)
      ? "stopped"
      : score < 20
        ? "blocked"
        : run?.activeAgent === agent.id && run.status === "running"
          ? "running"
          : "ready";
    return { ...agent, score, status };
  });
  return {
    status: run?.status ?? "idle",
    agents,
    logs: run?.logs ?? [],
    receipt: run?.receipt ?? [],
    result: run?.result ?? null,
    error: run?.error ?? null
  };
}

async function serveStatic(
  response: ServerResponse,
  filename: string,
  contentType: string
): Promise<void> {
  const content = await readFile(fileURLToPath(new URL(filename, webRoot)));
  response.writeHead(200, { "content-type": contentType });
  response.end(content);
}

async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  if (request.method === "GET" && url.pathname === "/") {
    await serveStatic(response, "index.html", "text/html; charset=utf-8");
    return;
  }
  if (request.method === "GET" && url.pathname === "/app.js") {
    await serveStatic(response, "app.js", "text/javascript; charset=utf-8");
    return;
  }
  if (request.method === "GET" && url.pathname === "/styles.css") {
    await serveStatic(response, "styles.css", "text/css; charset=utf-8");
    return;
  }
  if (request.method === "GET" && url.pathname === "/api/state") {
    sendJson(response, 200, stateSnapshot());
    return;
  }
  if (request.method === "GET" && url.pathname === "/api/timetable") {
    sendJson(response, 200, {
      teacher: timetable.teacher,
      dayStart: sampleTimetable.slots[0].start,
      dayEnd: sampleTimetable.slots[sampleTimetable.slots.length - 1].end,
      busySlots: extractBusySlots(timetable)
    });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/timetable") {
    const body = await readJson(request);
    if (!Array.isArray(body.busySlots)) {
      sendJson(response, 400, { error: "Provide a list of busy slots." });
      return;
    }
    const busySlots: BusySlotInput[] = [];
    for (const item of body.busySlots) {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        sendJson(response, 400, { error: "Each busy slot needs a start and end time." });
        return;
      }
      const slot = item as Record<string, unknown>;
      if (!isClockTime(slot.start) || !isClockTime(slot.end)) {
        sendJson(response, 400, { error: "Busy slot times must use 24-hour HH:MM format." });
        return;
      }
      busySlots.push({ start: slot.start, end: slot.end });
    }
    try {
      timetable = timetableWithBusySlots(sampleTimetable, busySlots);
    } catch (error) {
      sendJson(response, 400, {
        error: error instanceof Error ? error.message : "Busy slot data is invalid."
      });
      return;
    }
    sendJson(response, 200, { saved: true });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/start") {
    const body = await readJson(request);
    if (!Number.isInteger(body.stress) || Number(body.stress) < 1 || Number(body.stress) > 5) {
      sendJson(response, 400, { error: "Stress must be a whole number from 1 to 5." });
      return;
    }
    if (body.note !== undefined && typeof body.note !== "string") {
      sendJson(response, 400, { error: "Note must be text." });
      return;
    }
    if (
      body.timeOverride !== undefined &&
      body.timeOverride !== "" &&
      !isClockTime(body.timeOverride)
    ) {
      sendJson(response, 400, { error: "Time override must use 24-hour HH:MM format." });
      return;
    }
    if (currentRun?.status === "running") {
      sendJson(response, 409, { error: "A request is already running." });
      return;
    }

    currentRun = {
      logs: [],
      receipt: [],
      stoppedAgents: new Set<string>(),
      stopAll: false,
      status: "running",
      stress: Number(body.stress),
      note: typeof body.note === "string" ? body.note : "",
      currentTime:
        typeof body.timeOverride === "string" && body.timeOverride !== ""
          ? body.timeOverride
          : currentClockTime(),
      result: null,
      deleted: false
    };
    void processRun(currentRun);
    sendJson(response, 202, { started: true });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/stop") {
    const body = await readJson(request);
    if (!currentRun || currentRun.status !== "running") {
      sendJson(response, 409, { error: "There is no running request to stop." });
      return;
    }
    if (body.agentId === "all") {
      currentRun.stopAll = true;
      appendLog(currentRun, "Stop all requested.");
    } else if (typeof body.agentId === "string" &&
      registry.some((agent) => agent.id === body.agentId)) {
      currentRun.stoppedAgents.add(body.agentId);
      appendLog(currentRun, `Stop requested for ${body.agentId}.`);
    } else {
      sendJson(response, 400, { error: "Choose a registered agent or all." });
      return;
    }
    sendJson(response, 200, { stopped: true });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/resume") {
    if (!currentRun || currentRun.deleted) {
      sendJson(response, 409, { error: "There is no request to resume." });
      return;
    }
    if (currentRun.status === "running") {
      currentRun.stopAll = false;
      currentRun.stoppedAgents.clear();
      sendJson(response, 200, { resumed: true });
      return;
    }
    if (currentRun.status !== "stopped" || currentRun.note === null) {
      sendJson(response, 409, { error: "Start a new request to continue." });
      return;
    }
    currentRun.stopAll = false;
    currentRun.stoppedAgents.clear();
    appendLog(currentRun, "Resuming by restarting the stopped request.");
    void processRun(currentRun);
    sendJson(response, 200, { resumed: true });
    return;
  }

  if (request.method === "POST" && url.pathname === "/api/delete") {
    if (currentRun) {
      currentRun.deleted = true;
      currentRun.stopAll = true;
      currentRun.note = null;
      currentRun.logs.length = 0;
      currentRun.receipt.length = 0;
      currentRun.result = null;
      currentRun = null;
    }
    sendJson(response, 200, { deleted: true });
    return;
  }

  sendJson(response, 404, { error: "Not found." });
}

const server = createServer((request, response) => {
  void handle(request, response).catch((error: unknown) => {
    if (!response.headersSent) {
      sendJson(response, 500, { error: "The local request could not be completed." });
    } else {
      response.destroy();
    }
    if (!(error instanceof Error)) {
      console.error("Local server request failed.");
    }
  });
});

server.listen(3000, "127.0.0.1", () => {
  console.log("Teacher activity page: http://127.0.0.1:3000");
});
