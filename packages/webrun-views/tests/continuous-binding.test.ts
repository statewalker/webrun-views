import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ContinuousBinding } from "../src/index.js";

function bound(throttleMs = 50) {
  const written: number[] = [];
  const applied: number[] = [];
  const binding: ContinuousBinding<number> = new ContinuousBinding<number>({
    write: (v) => written.push(v),
    apply: (v) => {
      applied.push(v);
      // A widget that fires its own events when changed programmatically.
      binding.begin();
      binding.move(v);
      binding.end(v);
    },
    throttleMs,
  });
  return { binding, written, applied };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe("ContinuousBinding", () => {
  it("writes the first move at once and the trailing one after throttleMs", () => {
    const { binding, written } = bound(100);
    binding.begin();
    binding.move(1);
    binding.move(2);
    binding.move(3);
    expect(written).toEqual([1]);
    vi.advanceTimersByTime(99);
    expect(written).toEqual([1]);
    vi.advanceTimersByTime(1);
    expect(written).toEqual([1, 3]);
    binding.move(4);
    expect(written).toEqual([1, 3]);
    vi.advanceTimersByTime(100);
    expect(written).toEqual([1, 3, 4]);
    binding.end(4);
    expect(written).toEqual([1, 3, 4]);
    expect(binding.writes).toBe(3);
  });

  it("the end of a gesture writes its final value at once, cancelling the trailing move", () => {
    const { binding, written } = bound(100);
    binding.begin();
    binding.move(1);
    binding.move(2);
    binding.end(5);
    expect(written).toEqual([1, 5]);
    vi.advanceTimersByTime(500);
    expect(written).toEqual([1, 5]);
  });

  it("applies a remote value without writing it back", () => {
    const { binding, written, applied } = bound();
    binding.remote(7);
    expect(applied).toEqual([7]);
    expect(binding.local).toBe(7);
    expect(written).toEqual([]);
    binding.remote(7);
    expect(applied).toEqual([7]);
  });

  it("a gesture's final value is written again when a later remote value was deferred", () => {
    const { binding, written, applied } = bound();
    binding.remote(1);
    binding.begin();
    binding.move(2); // written at once
    binding.remote(2); // this client's own write, as shown
    binding.remote(3); // another client's, later in the hub's order
    binding.end(2);
    // The final value re-asserts after 3 in the hub's order: the gesture's final write wins.
    expect(written).toEqual([2, 2]);
    expect(applied).toEqual([1]);
    expect(binding.local).toBe(2);
    expect(binding.deferred).toBeUndefined();
  });

  it("a gesture whose deferred value is its own final write writes nothing more", () => {
    const { binding, written } = bound();
    binding.remote(1);
    binding.begin();
    binding.move(2);
    binding.remote(2);
    binding.end(2);
    expect(written).toEqual([2]);
  });

  it("a gesture that wrote nothing applies the value deferred during it", () => {
    const { binding, written, applied } = bound();
    binding.remote(1);
    binding.begin();
    binding.remote(2);
    expect(binding.deferred).toBe(2);
    expect(applied).toEqual([1]);
    // a click without a move ends where it began: nothing new to write
    binding.end(1);
    expect(written).toEqual([]);
    expect(applied).toEqual([1, 2]);
    expect(binding.local).toBe(2);
  });

  it("unlinked, the widget keeps its own view: nothing is written or applied; relinked, it jumps back", () => {
    const { binding, written, applied } = bound();
    binding.remote(1);
    binding.setFollow(false);
    expect(binding.follow).toBe(false);
    binding.begin();
    binding.move(9);
    binding.end(9);
    binding.remote(2);
    vi.advanceTimersByTime(500);
    expect(written).toEqual([]);
    expect(applied).toEqual([1]);
    expect(binding.shared).toBe(2);
    binding.setFollow(true);
    expect(applied).toEqual([1, 2]);
    expect(binding.local).toBe(2);
    expect(written).toEqual([]);
  });

  it("quiet: a programmatic change of the widget writes nothing", () => {
    const { binding, written } = bound();
    binding.quiet(() => {
      binding.begin();
      binding.move(3);
      binding.end(3);
    });
    expect(written).toEqual([]);
    expect(binding.inGesture).toBe(false);
  });
});
