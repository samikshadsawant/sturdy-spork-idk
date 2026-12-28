import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Activity } from "./types.js";

export type ActivityIdChooser = (
  stress: number,
  freeMinutes: number,
  approvedActivities: readonly Activity[],
  onRequest?: (sent: {
    stress: number;
    freeMinutes: number;
    activities: readonly Activity[];
  }) => void
) => Promise<string | null>;

export interface GeminiChooserOptions {
  apiKey?: string;
  model?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function readDotEnv(): Record<string, string> {
  try {
    const path = fileURLToPath(new URL("../.env", import.meta.url));
    const contents = readFileSync(path, "utf8");
    const values: Record<string, string> = {};
    for (const line of contents.split(/\r?\n/)) {
      const match = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
      if (match) {
        values[match[1]] = match[2].replace(/^(['"])(.*)\1$/, "$2");
      }
    }
    return values;
  } catch {
    return {};
  }
}

export function createGeminiActivityChooser(
  log: (message: string) => void,
  options: GeminiChooserOptions = {}
): ActivityIdChooser {
  const env = readDotEnv();
  const apiKey = options.apiKey ?? process.env.GEMINI_API_KEY ?? env.GEMINI_API_KEY ?? "";
  const model = options.model ?? process.env.GEMINI_MODEL ?? env.GEMINI_MODEL ?? "";
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 5000;

  return async (stress, freeMinutes, approvedActivities, onRequest) => {
    if (!apiKey || !model) {
      log("Gemini not configured; using the rule-based activity choice.");
      return null;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const url = new URL(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`
      );
      url.searchParams.set("key", apiKey);
      onRequest?.({ stress, freeMinutes, activities: approvedActivities });
      const response = await fetchImpl(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          systemInstruction: {
            parts: [{ text: "Choose one activity id from the supplied list. Reply with only that id." }]
          },
          contents: [{
            role: "user",
            parts: [{
              text: JSON.stringify({ stress, freeMinutes, activities: approvedActivities })
            }]
          }],
          generationConfig: { temperature: 0 }
        })
      });

      if (!response.ok) {
        log(`Gemini request failed (HTTP ${response.status}); using the rule-based activity choice.`);
        return null;
      }

      const result: unknown = await response.json();
      const id = extractText(result)?.trim();
      if (!id || !approvedActivities.some((activity) => activity.id === id)) {
        log("Gemini returned an invalid activity id; using the rule-based activity choice.");
        return null;
      }
      return id;
    } catch {
      log(
        controller.signal.aborted
          ? "Gemini request timed out; using the rule-based activity choice."
          : "Gemini request failed; using the rule-based activity choice."
      );
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
}

function extractText(value: unknown): string | undefined {
  if (!value || typeof value !== "object" || !("candidates" in value) ||
      !Array.isArray(value.candidates)) {
    return undefined;
  }
  const first = value.candidates[0];
  if (!first || typeof first !== "object" || !("content" in first)) {
    return undefined;
  }
  const content = first.content;
  if (!content || typeof content !== "object" || !("parts" in content) ||
      !Array.isArray(content.parts)) {
    return undefined;
  }
  const part = content.parts[0];
  return part && typeof part === "object" && "text" in part && typeof part.text === "string"
    ? part.text
    : undefined;
}
