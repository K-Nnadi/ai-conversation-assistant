import { describe, expect, test } from "bun:test";
import { clampMeter, computeLevel } from "./audio";

describe("computeLevel", () => {
  test("returns silence for an empty buffer", () => {
    expect(computeLevel([])).toEqual({ rms: 0, peak: 0 });
  });

  test("computes RMS and peak for a known buffer", () => {
    const level = computeLevel([0.5, -0.5, 0.5, -0.5]);
    expect(level.peak).toBeCloseTo(0.5);
    expect(level.rms).toBeCloseTo(0.5);
  });
});

describe("clampMeter", () => {
  test("clamps invalid and oversized values", () => {
    expect(clampMeter(Number.NaN)).toBe(0);
    expect(clampMeter(-1)).toBe(0);
    expect(clampMeter(0.4)).toBe(0.4);
    expect(clampMeter(2)).toBe(1);
  });
});
