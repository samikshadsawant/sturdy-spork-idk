import activities from "../../data/activities.json" with { type: "json" };
import type { Activity, AgentInput } from "../types.js";
import {
  createAgentIdentity,
  type SignedBody,
  type SignedReply
} from "../signing.js";
import type { ActivityIdChooser } from "../gemini.js";

const identity = createAgentIdentity();
export const publicKey = identity.publicKey;

export function runSupport(
  input: AgentInput,
  excludedActivityIds: readonly string[] = []
): Activity {
  const stress = input.stress;
  const freeMinutes = input.freeMinutes;
  if (stress === undefined || freeMinutes === undefined) {
    throw new Error("Support requires stress and free minutes.");
  }

  const activity = activities
    .filter((item) =>
      !excludedActivityIds.includes(item.id) &&
      item.minutes <= freeMinutes &&
      stress >= item.minStress &&
      stress <= item.maxStress
    )
    .sort((a, b) => a.minutes - b.minutes)[0];

  if (!activity) {
    throw new Error("No approved activity fits the available time and stress level.");
  }
  return activity;
}

export function runSignedSupport(
  input: AgentInput,
  task: Pick<SignedBody<unknown>, "taskId" | "nonce">,
  chooseActivityId?: ActivityIdChooser,
  log: (message: string) => void = () => {},
  excludedActivityIds: readonly string[] = [],
  onGeminiRequest?: (sent: {
    stress: number;
    freeMinutes: number;
    activities: readonly Activity[];
  }) => void
): Promise<SignedReply<unknown>> {
  return (async () => {
    const stress = input.stress;
    const freeMinutes = input.freeMinutes;
    if (stress === undefined || freeMinutes === undefined) {
      throw new Error("Support requires stress and free minutes.");
    }

    const availableActivities = activities.filter(
      (item) => !excludedActivityIds.includes(item.id)
    );
    let activity: Activity | undefined;
    if (chooseActivityId) {
      const id = await chooseActivityId(
        stress,
        freeMinutes,
        availableActivities,
        onGeminiRequest
      );
      activity = id
        ? availableActivities.find((approved) => approved.id === id)
        : undefined;
      if (activity) {
        log(`support-agent used Gemini activity id "${activity.id}".`);
      } else {
        log("support-agent used the rule-based fallback.");
      }
    } else {
      log("support-agent used the rule-based choice (Gemini is not enabled).");
    }
    if (!activity) {
      activity = runSupport(input, excludedActivityIds);
    }
    return identity.signReply({
      ...task,
      payload: activity
    });
  })();
}
