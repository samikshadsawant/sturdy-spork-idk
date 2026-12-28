import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { Timetable } from "./types.js";
import { runFlow } from "./flow.js";
import { createGeminiActivityChooser } from "./gemini.js";

const timetableUrl = new URL("../data/timetable.json", import.meta.url);
const timetable = JSON.parse(await readFile(fileURLToPath(timetableUrl), "utf8")) as Timetable;

console.log("Teacher activity demo (all data is made up).");
await runFlow({
  stress: 4,
  note: "Class was very hard today",
  currentTime: "11:00",
  timetable,
  chooseActivityId: createGeminiActivityChooser(console.log)
});
