import assert from "node:assert/strict";
import { test } from "node:test";
import {
  type Action,
  Capture,
  type Device,
  demandFromWheel,
  loadWheel,
  pressedOnWheel,
  saveWheel,
  type WheelSetup,
} from "../src/wheel.ts";

/** A wheel whose pedals rest at 1 and read -1 when pressed, as most do. */
const rig = (
  { steer = 0, throttle = 1, brake = 1 } = {},
  pressed: number[] = [],
): Device[] => [
  {
    id: "Wheel",
    axes: [steer, 0, throttle, brake],
    buttons: Array.from({ length: 12 }, (_, i) => ({
      value: pressed.includes(i) ? 1 : 0,
    })),
  },
];

/** Shows a capture some readings and returns what it learned at the last one. */
function learn(action: Action, readings: Device[][], known = {}) {
  const capture = new Capture(action, rig(), known);
  const found = readings.map((devices) => capture.see(devices));
  assert.ok(
    found.slice(0, -1).every((binding) => !binding),
    "too early",
  );
  return found.at(-1);
}

function learnAll(): WheelSetup {
  const steer = learn("steer", [
    rig({ steer: -0.1 }),
    rig({ steer: -0.25 }),
    rig({ steer: -0.01 }),
  ]);
  assert.ok(steer);
  const throttle = learn(
    "throttle",
    [rig({ throttle: 0 }), rig({ throttle: -1 }), rig()],
    { steer },
  );
  assert.ok(throttle);
  const brake = learn("brake", [rig({ brake: -1 }), rig()], {
    steer,
    throttle,
  });
  assert.ok(brake);
  const gearUp = learn("gearUp", [rig({}, [4]), rig()]);
  return { steer, throttle, brake, gearUp };
}

test("a wheel is learned by moving each control and letting go", () => {
  const setup = learnAll();
  const on = { device: "Wheel", kind: "axis" };
  assert.deepEqual(setup.steer, { ...on, index: 0, rest: 0, end: -0.25 });
  assert.deepEqual(setup.throttle, { ...on, index: 2, rest: 1, end: -1 });
  assert.deepEqual(setup.brake, { ...on, index: 3, rest: 1, end: -1 });
  assert.equal(setup.gearUp?.index, 4);
});

test("the wheel turning a little doesn't pass for a pedal", () => {
  const { steer } = learnAll();
  const found = learn(
    "throttle",
    [rig({ steer: 0.9 }), rig({ throttle: -1, steer: 0.9 }), rig()],
    { steer },
  );
  assert.equal(found?.index, 2);
});

test("wheel and pedals drive, with full lock where it was learned", () => {
  const setup = learnAll();
  const at = (reading: Parameters<typeof rig>[0]) =>
    demandFromWheel(setup, rig(reading));
  assert.deepEqual(at({}), {
    throttle: 0,
    brake: 0,
    steer: 0,
    keyboard: false,
    direct: true,
  });
  assert.equal(at({ steer: -0.125 }).steer, 0.5, "left is positive");
  assert.equal(at({ steer: 0.25 }).steer, -1);
  assert.equal(at({ steer: 1 }).steer, -1, "never past full lock");
  assert.equal(at({ throttle: -1 }).throttle, 1);
  // Three quarters down, less the slack at each end.
  assert.ok(Math.abs(at({ brake: -0.5 }).brake - 0.72 / 0.94) < 1e-9);
  assert.equal(at({ throttle: 0.97 }).throttle, 0, "a pedal may rest unevenly");
});

test("two pedals sharing one axis are told apart", () => {
  const known = {
    throttle: { device: "Wheel", kind: "axis", index: 1, rest: 0, end: -1 },
  } as const;
  const shared = (value: number): Device[] => [
    { id: "Wheel", axes: [0, value], buttons: [] },
  ];
  const capture = new Capture("brake", shared(0), known);
  assert.equal(capture.see(shared(-1)), undefined, "that is the throttle");
  assert.equal(capture.see(shared(0)), undefined);
  assert.equal(capture.see(shared(1)), undefined);
  const brake = capture.see(shared(0));
  assert.equal(brake?.end, 1);
  const steer = { ...known.throttle, index: 0 };
  const demand = demandFromWheel({ ...known, steer, brake }, shared(-1));
  assert.deepEqual([demand.throttle, demand.brake], [1, 0]);
});

test("a pedal the browser hasn't heard from yet isn't half pressed", () => {
  const demand = demandFromWheel(learnAll(), rig({ throttle: 0, brake: 0 }));
  // Browsers report 0 until a pedal first moves, which looks like halfway.
  assert.deepEqual([demand.throttle, demand.brake], [0, 0]);
});

test("pedals plugged in separately work, and unplugged ones are released", () => {
  const setup = learnAll();
  setup.throttle = { ...setup.throttle, device: "Pedals" };
  const pedals = { id: "Pedals", axes: [0, 0, -1], buttons: [] };
  assert.equal(demandFromWheel(setup, [...rig(), pedals]).throttle, 1);
  assert.equal(demandFromWheel(setup, rig()).throttle, 0);
});

test("only the buttons that were learned do anything", () => {
  assert.deepEqual(
    [...pressedOnWheel(learnAll(), rig({}, [4, 5]))],
    ["gearUp"],
  );
});

test("a learned wheel is remembered, and nonsense is ignored", () => {
  const texts = new Map<string, string>();
  const store = {
    getItem: (key: string) => texts.get(key) ?? null,
    setItem: (key: string, text: string) => texts.set(key, text),
  };
  assert.equal(loadWheel(store), undefined);
  const setup = learnAll();
  assert.ok(saveWheel(store, setup));
  assert.deepEqual(loadWheel(store), setup);
  saveWheel(store, undefined);
  assert.equal(loadWheel(store), undefined);
  for (const text of ["{", "[]", "3", '{"steer":{}}']) {
    texts.set("outlap.wheel", text);
    assert.equal(loadWheel(store), undefined, text);
  }
});
