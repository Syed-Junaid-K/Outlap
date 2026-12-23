import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { type CarState, readState } from "../src/car-state.ts";
import { type Controls, type Demand, Hands } from "../src/controls.ts";
import { FixedSteps, STEPS_PER_SECOND } from "../src/fixed-steps.ts";
import {
  CIRCLE_CENTRES,
  CONES,
  LANE_WIDTH,
  LINE_RADIUS,
} from "../src/skidpad.ts";
import type { CarSpec } from "../src/spec.ts";
import { initSync, peakSlip, Sim } from "../src/wasm/outlap_wasm.js";

const file = (relative: string) =>
  readFileSync(new URL(relative, import.meta.url));

initSync({ module: file("../src/wasm/outlap_wasm_bg.wasm") });
const EV = file("../../cars/reference-ev.json").toString();
const spec: CarSpec = JSON.parse(EV);

const NOTHING: Demand = { throttle: 0, brake: 0, steer: 0, keyboard: true };

/** A car and someone at the keyboard. */
class Drive {
  readonly #sim = new Sim(EV);
  readonly #hands = new Hands(spec, peakSlip());
  state: CarState = readState(this.#sim.state());
  controls: Controls = { throttle: 0, brake: 0, steer: 0 };

  step(demand: Partial<Demand>) {
    this.controls = this.#hands.move({ ...NOTHING, ...demand }, this.state);
    const { throttle, brake, steer } = this.controls;
    this.#sim.step(throttle, brake, steer, 1);
    this.state = readState(this.#sim.state());
  }

  hold(demand: Partial<Demand>, seconds: number) {
    for (let i = 0; i < seconds * STEPS_PER_SECOND; i++) this.step(demand);
  }

  /** Angle from where the car points to where it goes, in radians. */
  get sideslip(): number {
    return Math.atan2(this.state.left, this.state.forward);
  }
}

test("the skidpad has the cones and sizes in the rules", () => {
  assert.equal(CONES.length, 2 * (17 + 13));
  const [left, right] = CIRCLE_CENTRES;
  assert.equal(left.y - right.y, 18.25);
  for (const { x, y } of [left, right]) {
    const distances = CONES.map((cone) => Math.hypot(cone.x - x, cone.y - y));
    const at = (radius: number) =>
      distances.filter((distance) => Math.abs(distance - radius) < 1e-9).length;
    assert.equal(at(15.25 / 2), 17);
    assert.equal(at(21.25 / 2), 13);
  }
});

test("no cone stands in the way in or round", () => {
  for (const cone of CONES) {
    assert.ok(Math.abs(cone.y) >= LANE_WIDTH / 2, "in the way in or out");
    for (const { x, y } of CIRCLE_CENTRES) {
      const fromLine = Math.abs(
        Math.hypot(cone.x - x, cone.y - y) - LINE_RADIUS,
      );
      assert.ok(fromLine >= LANE_WIDTH / 2 - 1e-9, "on the circle");
    }
  }
});

test("the physics runs 240 steps a second at any frame rate", () => {
  for (const fps of [24, 60, 75, 144]) {
    const steps = new FixedSteps();
    let total = 0;
    for (let frame = 0; frame < fps * 10; frame++) {
      total += steps.advance(1 / fps);
      assert.ok(steps.fraction >= 0 && steps.fraction < 1);
    }
    assert.ok(Math.abs(total - 2400) <= 1, `${total} steps at ${fps} fps`);
  }
});

test("coming back to a hidden tab doesn't run minutes of driving at once", () => {
  assert.ok(new FixedSteps().advance(300) <= 0.1 * STEPS_PER_SECOND);
});

test("the numbers from the physics are read in the right order", () => {
  const drive = new Drive();
  drive.hold({ throttle: 1 }, 1);
  const { state } = drive;
  assert.ok(state.x > 1 && state.forward > 3 && state.speed > 3);
  assert.ok(Math.abs(state.y) < 1e-9 && Math.abs(state.heading) < 1e-9);
  assert.equal(state.gear, 1);
  assert.ok(state.acceleration.forward > 3, "speeding up");
  const loads = state.wheels.map((wheel) => wheel.load);
  const total = loads.reduce((sum, load) => sum + load);
  assert.ok(total > 2943 && total < 3200, `${total} N`);
  assert.ok((loads[2] ?? 0) > (loads[0] ?? 0), "weight goes to the rear");
  assert.ok((state.wheels[2]?.slipRatio ?? 0) > 0, "driven wheels slip");
  assert.ok((state.wheels[2]?.speed ?? 0) > 10);
});

test("left and right steer the way they say", () => {
  const drive = new Drive();
  drive.hold({ throttle: 1 }, 1);
  drive.hold({ steer: 1 }, 0.5);
  assert.ok(drive.state.y > 0 && drive.state.yawRate > 0);
});

test("holding a steering key turns as hard as the front tyres can, no harder", () => {
  const drive = new Drive();
  drive.hold({ throttle: 1 }, 1.5);
  drive.hold({ steer: 1 }, 0.6);
  const angle = drive.state.wheels[0]?.slipAngle ?? 0;
  assert.ok(Math.abs(Math.tan(angle) / peakSlip() - 1) < 0.15, `${angle} rad`);
});

test("a steering wheel turns the front wheels exactly as far as it says", () => {
  const drive = new Drive();
  drive.hold({ throttle: 1 }, 1);
  drive.step({ steer: 0.3, throttle: 0.4, keyboard: false, direct: true });
  assert.deepEqual(drive.controls, { throttle: 0.4, brake: 0, steer: 0.3 });
});

test("full lock is there when parking", () => {
  const drive = new Drive();
  drive.hold({ steer: 1 }, 1);
  assert.equal(drive.controls.steer, 1);
});

test("letting go of everything in a slide lets the car catch itself", () => {
  // From a steady corner, then too much throttle on a gamepad trigger. Keys
  // ease off by themselves to avoid this.
  for (const throttle of [0.5, 0.7, 1]) {
    const drive = new Drive();
    drive.hold({ throttle: 1 }, 1);
    drive.hold({ steer: 1, throttle: 0.15, keyboard: false }, 0.7);
    let time = 0;
    while (Math.abs(drive.sideslip) < 0.25) {
      drive.step({ steer: 1, throttle, keyboard: false });
      time += 1 / STEPS_PER_SECOND;
      assert.ok(time < 3, "should start a slide");
    }
    let worst = 0;
    for (let i = 0; i < 2.5 * STEPS_PER_SECOND; i++) {
      drive.step({ keyboard: false });
      worst = Math.max(worst, Math.abs(drive.sideslip));
    }
    assert.ok(worst < 0.9, `${worst} rad sideways after ${throttle} throttle`);
    assert.ok(Math.abs(drive.sideslip) < 0.03, "straight again");
  }
});

test("holding throttle and steering keys together doesn't spin the car", () => {
  const drive = new Drive();
  drive.hold({ throttle: 1 }, 1);
  for (let i = 0; i < 6 * STEPS_PER_SECOND; i++) {
    drive.step({ throttle: 1, steer: 1 });
    assert.ok(Math.abs(drive.sideslip) < 0.25, `${drive.sideslip} rad`);
  }
});

test("holding the brake key stops the car straight, without locking up", () => {
  const drive = new Drive();
  drive.hold({ throttle: 1 }, 2);
  const start = drive.state;
  let stopped = 0;
  while (drive.state.speed > 0.5) {
    drive.step({ brake: 1 });
    stopped += 1 / STEPS_PER_SECOND;
    assert.ok(stopped < 5, "should stop");
  }
  const distance = drive.state.x - start.x;
  // The best 1.4 of grip could do is v^2 / (2 * 1.4 g).
  const best = start.speed ** 2 / (2 * 1.4 * 9.81);
  assert.ok(distance < 1.35 * best, `${distance} m, at best ${best} m`);
  assert.ok(Math.abs(drive.state.y) < 0.01);
});

test("the brake key still stops the car when it is sideways", () => {
  const drive = new Drive();
  drive.hold({ throttle: 1 }, 1);
  drive.hold({ steer: 1, throttle: 0.15, keyboard: false }, 0.7);
  while (Math.abs(drive.sideslip) < 0.6) {
    drive.step({ steer: 1, throttle: 1, keyboard: false });
  }
  const speed = drive.state.speed;
  let time = 0;
  while (drive.state.speed > 0.5) {
    drive.step({ brake: 1 });
    time += 1 / STEPS_PER_SECOND;
    assert.ok(time < 10, "should stop");
  }
  // Sliding tyres still have about 1.1 g, and the pedal takes 0.25 s.
  const quickest = speed / (1.1 * 9.81);
  console.log(`brake: ${time.toFixed(2)} s, quickest ${quickest.toFixed(2)} s`);
  assert.ok(time < 1.3 * quickest + 0.25, `${time} s from ${speed} m/s`);
});

/**
 * Laps a circle like a person: acts on what it saw 0.2 s ago, guesses where the
 * car has got to since, and steers for a point a little further round.
 */
function lapCircle(circle: 0 | 1, targetSpeed: number, keyboard: boolean) {
  const drive = new Drive();
  const seen: CarState[] = [];
  const centre = CIRCLE_CENTRES[circle];
  const side = circle === 0 ? 1 : -1;
  while (drive.state.x < centre.x - 2) {
    drive.step({ throttle: drive.state.speed < targetSpeed ? 1 : 0 });
  }
  let demand: Partial<Demand> = {};
  let [turned, before, time] = [0, (-side * Math.PI) / 2, 0];
  let [widest, sideways] = [0, 0];
  const lapTimes: number[] = [];
  for (let step = 0; lapTimes.length < 4; step++) {
    assert.ok(step < 60 * STEPS_PER_SECOND, "should get round");
    seen.push(drive.state);
    if (step % 12 === 0) {
      const car = seen[Math.max(0, seen.length - 48)] as CarState;
      const turn = car.yawRate * 0.2;
      const course = car.heading + Math.atan2(car.left, car.forward) + turn;
      const x = car.x + car.speed * 0.2 * Math.cos(course - turn / 2);
      const y = car.y + car.speed * 0.2 * Math.sin(course - turn / 2);
      const ahead =
        Math.atan2(y - centre.y, x - centre.x) +
        (side * car.speed * 0.7) / LINE_RADIUS;
      const dx = centre.x + LINE_RADIUS * Math.cos(ahead) - x;
      const dy = centre.y + LINE_RADIUS * Math.sin(ahead) - y;
      // Turning at this rate leads round an arc to the point ahead.
      const across = dy * Math.cos(course) - dx * Math.sin(course);
      const wanted = (2 * across * car.speed) / (dx * dx + dy * dy);
      const more = side * (wanted - car.yawRate);
      demand = keyboard
        ? {
            steer: more > 0 ? side : more < -1.5 ? -side : 0,
            throttle: car.speed < targetSpeed ? 1 : 0,
          }
        : {
            steer: Math.max(-1, Math.min(1, side * (0.45 + 0.4 * more))),
            throttle: Math.max(0, Math.min(0.5, targetSpeed - car.speed)),
          };
    }
    drive.step({ ...demand, keyboard });
    time += 1 / STEPS_PER_SECOND;
    const dx = drive.state.x - centre.x;
    const dy = drive.state.y - centre.y;
    const now = Math.atan2(dy, dx);
    turned += side * Math.atan2(Math.sin(now - before), Math.cos(now - before));
    before = now;
    sideways = Math.max(sideways, Math.abs(drive.sideslip));
    if (lapTimes.length > 0) {
      const off = Math.abs(Math.hypot(dx, dy) - LINE_RADIUS);
      widest = Math.max(widest, off);
    }
    if (turned >= 2 * Math.PI * (lapTimes.length + 1)) {
      lapTimes.push(time);
      time = 0;
    }
  }
  return { slowest: Math.max(...lapTimes.slice(1)), widest, sideways };
}

for (const circle of [0, 1] as const) {
  const name = circle === 0 ? "left" : "right";

  test(`the ${name} circle can be lapped between the cones with a stick`, () => {
    const { slowest, widest } = lapCircle(circle, 9, false);
    console.log(`stick: ${slowest.toFixed(2)} s, ${widest.toFixed(2)} m off`);
    // Half the lane, less half the width of the car.
    assert.ok(widest < LANE_WIDTH / 2 - 0.7, `${widest.toFixed(2)} m off line`);
    assert.ok(slowest < 6.6, `${slowest.toFixed(2)} s a lap`);
  });

  test(`the ${name} circle can be lapped with arrow keys, less tidily`, () => {
    const { slowest, widest, sideways } = lapCircle(circle, 8, true);
    console.log(`keys: ${slowest.toFixed(2)} s, ${widest.toFixed(2)} m off`);
    assert.ok(widest < 1.6, `${widest.toFixed(2)} m off line`);
    assert.ok(sideways < 0.2, "never close to spinning");
    assert.ok(slowest < 7.6, `${slowest.toFixed(2)} s a lap`);
  });
}
