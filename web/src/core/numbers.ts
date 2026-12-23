/** 950, 3.2k, 41k, 1.3M */
export function short(value: number): string {
  if (value < 1000) return String(value);
  const [n, unit] = value < 999_500 ? [value / 1000, "k"] : [value / 1_000_000, "M"];
  return `${n < 10 ? n.toFixed(1).replace(/\.0$/, "") : String(Math.round(n))}${unit}`;
}

export function bytes(value: number): string {
  if (value < 1024) return `${String(value)} B`;
  const kb = value / 1024;
  return kb < 1024 ? `${String(Math.round(kb))} KB` : `${(kb / 1024).toFixed(1)} MB`;
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

/** Four characters per token is rough, so every place that shows this says "about". */
export function aboutTokens(chars: number): string {
  const tokens = chars / 4;
  const rounded = tokens < 100 ? Math.ceil(tokens) : Math.round(tokens / 10) * 10;
  return `about ${plural(rounded, "token")}`;
}
