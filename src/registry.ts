export const registry = [
  {
    id: "check-in-agent",
    owner: "teacher-support-demo",
    skill: "check-in",
    allowedFields: ["stress", "note"]
  },
  {
    id: "schedule-agent",
    owner: "teacher-support-demo",
    skill: "schedule",
    allowedFields: ["timetable"]
  },
  {
    id: "support-agent",
    owner: "teacher-support-demo",
    skill: "support",
    allowedFields: ["stress", "freeMinutes"]
  }
] as const;
