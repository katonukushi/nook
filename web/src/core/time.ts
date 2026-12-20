const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Sidebar time labels, as in Figma: "now", "2 h", "Yesterday", "3 d", "Last week", "47 d". */
export function relativeTime(iso: string, now: number): string {
  const ago = Math.max(0, now - Date.parse(iso));
  if (ago < HOUR) return "now";
  if (ago < DAY) return `${String(Math.floor(ago / HOUR))} h`;
  if (ago < 2 * DAY) return "Yesterday";
  if (ago < 7 * DAY) return `${String(Math.floor(ago / DAY))} d`;
  if (ago < 14 * DAY) return "Last week";
  return `${String(Math.floor(ago / DAY))} d`;
}
