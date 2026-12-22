export interface RankedEntry {
  score: number;
  ranks: Array<number | null>;
}

/** Reciprocal Rank Fusion: score = sum(weight_i / (k + rank_i)), ranks start at 1. */
export function rrfFuse(lists: Array<{ keys: string[]; weight: number }>, k: number): Map<string, RankedEntry> {
  const out = new Map<string, RankedEntry>();
  lists.forEach((list, listIndex) => {
    const seen = new Set<string>();
    let rank = 0;
    for (const key of list.keys) {
      if (seen.has(key)) continue;
      seen.add(key);
      rank += 1;
      let entry = out.get(key);
      if (!entry) {
        entry = { score: 0, ranks: lists.map(() => null) };
        out.set(key, entry);
      }
      entry.score += list.weight / (k + rank);
      entry.ranks[listIndex] = rank;
    }
  });
  return out;
}

/** Keep hits until the token budget is spent. Always returns at least one hit when non-empty. */
export function trimToBudget<T extends { tokens: number }>(items: T[], budgetTokens: number): T[] {
  if (budgetTokens <= 0) return [];
  const out: T[] = [];
  let used = 0;
  for (const item of items) {
    if (out.length > 0 && used + item.tokens > budgetTokens) break;
    out.push(item);
    used += item.tokens;
    if (used >= budgetTokens) break;
  }
  return out;
}
