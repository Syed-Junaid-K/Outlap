import assert from "node:assert/strict";
import { test } from "node:test";
import { demandFromKeys, demandFromPad } from "../src/input.ts";

/** A gamepad in the browser's standard layout. */
const pad = (stick: number, pressed: Record<number, number> = {}) => ({
  axes: [stick, 0, 0, 0],
  buttons: Array.from({ length: 17 }, (_, i) => ({ value: pressed[i] ?? 0 })),
});

test("arrow keys and WASD both drive", () => {
  for (const [up, down, left, right] of [
    ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"],
    ["KeyW", "KeyS", "KeyA", "KeyD"],
  ] as const) {
    assert.equal(demandFromKeys(new Set([up])).throttle, 1);
    assert.equal(demandFromKeys(new Set([down])).brake, 1);
    assert.equal(demandFromKeys(new Set([left])).steer, 1, "left is positive");
    assert.equal(demandFromKeys(new Set([right])).steer, -1);
    assert.equal(demandFromKeys(new Set([left, right])).steer, 0);
  }
});

test("triggers are the pedals and the left stick steers", () => {
  const demand = demandFromPad(pad(-1, { 7: 0.6, 6: 0.25 }));
  assert.deepEqual(demand, {
    throttle: 0.6,
    brake: 0.25,
    steer: 1,
    keyboard: false,
  });
  assert.equal(demandFromPad(pad(1)).steer, -1);
});

test("a stick that doesn't quite centre is ignored, and small moves are gentle", () => {
  assert.equal(demandFromPad(pad(0.07)).steer, 0);
  assert.equal(demandFromPad(pad(-0.07)).steer, 0);
  const half = demandFromPad(pad(-0.5)).steer;
  assert.ok(half > 0.2 && half < 0.45, `${half}`);
});
