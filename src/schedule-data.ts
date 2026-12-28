import type { Timetable, TimetableSlot } from "./types.js";

export interface BusySlotInput {
  start: string;
  end: string;
}

function toMinutes(value: string): number {
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

export function isClockTime(value: unknown): value is string {
  if (typeof value !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) {
    return false;
  }
  return true;
}

export function timetableWithBusySlots(
  base: Timetable,
  busySlots: BusySlotInput[]
): Timetable {
  const dayStart = Math.min(...base.slots.map((slot) => toMinutes(slot.start)));
  const dayEnd = Math.max(...base.slots.map((slot) => toMinutes(slot.end)));
  const sorted = busySlots
    .map((slot) => ({ start: slot.start, end: slot.end }))
    .sort((a, b) => toMinutes(a.start) - toMinutes(b.start));

  let previousEnd = dayStart;
  for (const slot of sorted) {
    if (!isClockTime(slot.start) || !isClockTime(slot.end)) {
      throw new Error("Busy slot times must use 24-hour HH:MM format.");
    }
    const start = toMinutes(slot.start);
    const end = toMinutes(slot.end);
    if (start < dayStart || end > dayEnd || start >= end) {
      throw new Error(`Busy slots must be within ${base.slots[0].start}-${base.slots[base.slots.length - 1].end} and end after they start.`);
    }
    if (start < previousEnd) {
      throw new Error("Busy slots must not overlap.");
    }
    previousEnd = end;
  }

  const slots: TimetableSlot[] = [];
  let cursor = dayStart;
  for (const slot of sorted) {
    const start = toMinutes(slot.start);
    if (start > cursor) {
      slots.push({ start: formatTime(cursor), end: slot.start, status: "free" });
    }
    slots.push({ ...slot, status: "busy" });
    cursor = toMinutes(slot.end);
  }
  if (cursor < dayEnd) {
    slots.push({
      start: formatTime(cursor),
      end: formatTime(dayEnd),
      status: "free"
    });
  }

  return { teacher: base.teacher, slots };
}

export function extractBusySlots(timetable: Timetable): BusySlotInput[] {
  return timetable.slots
    .filter((slot) => slot.status === "busy")
    .map(({ start, end }) => ({ start, end }));
}

function formatTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}
