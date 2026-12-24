const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Sidebar time labels, as in Figma: "now", "12 min", "2 h", "1 d", "47 d". */
export function relativeTime(iso: string, now: number): string {
  const ago = Math.max(0, now - Date.parse(iso));
  if (ago < MINUTE) return "now";
  if (ago < HOUR) return `${String(Math.floor(ago / MINUTE))} min`;
  if (ago < DAY) return `${String(Math.floor(ago / HOUR))} h`;
  return `${String(Math.floor(ago / DAY))} d`;
}

/** The same label inside a sentence: "2 h ago", "just now". */
export function timeAgo(iso: string, now: number): string {
  const label = relativeTime(iso, now);
  return label === "now" ? "just now" : `${label} ago`;
}

/** By the calendar: "Today", "Yesterday", "3 d ago". */
export function dayAgo(iso: string, now: number): string {
  const midnight = (at: number): number => new Date(at).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(now) - midnight(Date.parse(iso))) / DAY);
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : `${String(days)} d ago`;
}

/** By the calendar: "At the next start" once the time is over, "Tomorrow", "In 3 d". */
export function dayAhead(iso: string, now: number): string {
  if (Date.parse(iso) <= now) return "At the next start";
  const midnight = (at: number): number => new Date(at).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(Date.parse(iso)) - midnight(now)) / DAY);
  return days <= 0 ? "Today" : days === 1 ? "Tomorrow" : `In ${String(days)} d`;
}

/** "14:02" */
export function timeOfDay(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
}

/** "14:02" today, else "20 Dec, 14:02", with the year when it is another one. */
export function clock(iso: string, now: number): string {
  const at = new Date(iso);
  const today = new Date(now);
  const time = timeOfDay(iso);
  if (at.toDateString() === today.toDateString()) return time;
  const day = at.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(at.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }) });
  return `${day}, ${time}`;
}
