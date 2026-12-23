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

/** Four characters per token is rough, so a sentence that shows this says "about". */
function tokensIn(chars: number): number {
  const tokens = chars / 4;
  return tokens < 100 ? Math.ceil(tokens) : Math.round(tokens / 10) * 10;
}

export function aboutTokens(chars: number): string {
  return `about ${plural(tokensIn(chars), "token")}`;
}

/** For a column that says tokens: "7,000". */
export function tokenCount(chars: number): string {
  return tokensIn(chars).toLocaleString("en-US");
}
