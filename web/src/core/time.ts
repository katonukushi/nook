const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Sidebar time labels, as in Figma: "now", "12 min", "2 h", "Yesterday", "3 d", "Last week", "47 d". */
export function relativeTime(iso: string, now: number): string {
  const ago = Math.max(0, now - Date.parse(iso));
  if (ago < MINUTE) return "now";
  if (ago < HOUR) return `${String(Math.floor(ago / MINUTE))} min`;
  if (ago < DAY) return `${String(Math.floor(ago / HOUR))} h`;
  if (ago < 2 * DAY) return "Yesterday";
  if (ago < 7 * DAY) return `${String(Math.floor(ago / DAY))} d`;
  if (ago < 14 * DAY) return "Last week";
  return `${String(Math.floor(ago / DAY))} d`;
}

/** The same label inside a sentence: "2 h ago", "yesterday". */
export function timeAgo(iso: string, now: number): string {
  const label = relativeTime(iso, now);
  return /\d/.test(label) ? `${label} ago` : label === "now" ? "just now" : label.toLowerCase();
}

/** "14:02" today, else "20 Dec, 14:02", with the year when it is another one. */
export function clock(iso: string, now: number): string {
  const at = new Date(iso);
  const today = new Date(now);
  const time = at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (at.toDateString() === today.toDateString()) return time;
  const day = at.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(at.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }) });
  return `${day}, ${time}`;
}
