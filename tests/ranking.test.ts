import { describe, expect, it } from "vitest";
import { rrfFuse, trimToBudget } from "../src/core/ranking.js";

describe("rrfFuse", () => {
  it("scores each list with weight / (k + rank) and tracks ranks", () => {
    const fused = rrfFuse(
      [
        { keys: ["a", "b"], weight: 0.4 },
        { keys: ["b", "c"], weight: 0.6 },
      ],
      60,
    );
    expect(fused.get("a")?.score).toBeCloseTo(0.4 / 61, 10);
    expect(fused.get("b")?.score).toBeCloseTo(0.4 / 62 + 0.6 / 61, 10);
    expect(fused.get("c")?.score).toBeCloseTo(0.6 / 62, 10);
    expect(fused.get("b")?.ranks).toEqual([2, 1]);
    expect(fused.get("a")?.ranks).toEqual([1, null]);
  });

  it("ignores duplicate keys inside one list and zero-weight lists shrink nothing", () => {
    const fused = rrfFuse(
      [
        { keys: ["a", "a", "b"], weight: 1 },
        { keys: ["a"], weight: 0 },
      ],
      60,
    );
    expect(fused.get("a")?.score).toBeCloseTo(1 / 61, 10);
    expect(fused.get("a")?.ranks).toEqual([1, 1]);
    expect(fused.get("b")?.score).toBeCloseTo(1 / 62, 10);
  });
});

describe("trimToBudget", () => {
  const items = [{ tokens: 100 }, { tokens: 100 }, { tokens: 50 }, { tokens: 10 }];

  it("keeps items while they fit the budget", () => {
    expect(trimToBudget(items, 150).length).toBe(1);
    expect(trimToBudget(items, 250).length).toBe(3);
    expect(trimToBudget(items, 255).length).toBe(3);
    expect(trimToBudget(items, 260).length).toBe(4);
    expect(trimToBudget(items, 1000).length).toBe(4);
  });

  it("always keeps one item when non-empty and returns empty for zero budget", () => {
    expect(trimToBudget(items, 1).length).toBe(1);
    expect(trimToBudget(items, 0)).toEqual([]);
    expect(trimToBudget([], 500)).toEqual([]);
  });
});
