/**
 * Long clips (2–3 min) would lose their ending to the size limit, and the AI would mark them as not
 * closing the idea: they keep the beginning (hook) and the end (payoff), with the middle omitted.
 */
export function condense(text: string, max = 900) {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const head = t.slice(0, Math.round(max * 0.62)).replace(/\s+\S*$/, "");
  const tail = t.slice(-Math.round(max * 0.32)).replace(/^\S*\s+/, "");
  return `${head} […] ${tail}`;
}
