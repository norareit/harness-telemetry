// The times of the JSON contracts, `harness-usage reads` and `units`: what `--since` accepts and how a time is
// written in a document.

const SINCE =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?)?$/;

/**
 * An ISO 8601 date (midnight UTC) or date-time, `Z` or `±HH:MM` after it, UTC
 * where it has neither, as a Date. A day or time that does not exist is
 * refused, as the Date constructor would roll it over.
 */
export function parseSince(text) {
  const refusal = new Error(`--since "${text}" is not an ISO 8601 date or date-time`);
  const match = SINCE.exec(text);
  if (!match) throw refusal;
  const [year, month, day, hour = 0, minute = 0, second = 0] = match.slice(1, 7).map((part) => Number(part ?? 0));
  const millisecond = Number((match[7] ?? "").padEnd(3, "0") || 0);
  const wall = new Date(Date.UTC(year, month - 1, day, hour, minute, second, millisecond));
  const roundTrips =
    wall.getUTCFullYear() === year && wall.getUTCMonth() === month - 1 && wall.getUTCDate() === day &&
    wall.getUTCHours() === hour && wall.getUTCMinutes() === minute && wall.getUTCSeconds() === second;
  if (!roundTrips) throw refusal;

  const zone = match[8];
  if (!zone || zone === "Z") return wall;
  const [offsetHour, offsetMinute] = zone.slice(1).split(":").map(Number);
  if (offsetHour > 23 || offsetMinute > 59) throw refusal;
  const offset = (offsetHour * 60 + offsetMinute) * 60_000;
  return new Date(wall.getTime() - (zone[0] === "+" ? offset : -offset));
}

// YYYY-MM-DDTHH:MM:SSZ, with milliseconds only when they are not zero.
export function timeText(date) {
  return new Date(date).toISOString().replace(".000Z", "Z");
}
