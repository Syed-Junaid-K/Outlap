// Tests for the tracks and for timing a run.
import assert from "node:assert/strict";
import { test } from "node:test";
import { BestTimes } from "../src/best-times.ts";
import type { CarState } from "../src/car-state.ts";
import { STEPS_PER_SECOND } from "../src/fixed-steps.ts";
import { crossing, Run } from "../src/run.ts";
import { CIRCLE_CENTRES, LINE_RADIUS } from "../src/skidpad.ts";
import { distanceTo, type Gate, type Point, type Track } from "../src/track.ts";
import { TRACKS } from "../src/tracks.ts";
import { box, Drive } from "./drive.ts";

const [SKIDPAD, ACCELERATION, AUTOCROSS] = TRACKS as [Track, Track, Track];

/** The middle of the track from end to end, for the ones laid out in pieces. */
const middle = (track: Track): Point[] =>
  track.lanes.flatMap(({ line }) => line.slice(1));

const lengthOf = (line: Point[]) =>
  line.slice(1).reduce((sum, { x, y }, i) => {
    const from = line[i] as Point;
    return sum + Math.hypot(x - from.x, y - from.y);
  }, 0);

/** Points along a circle from the start line, all the way round. */
function lap(circle: 0 | 1): Point[] {
  const { x, y } = CIRCLE_CENTRES[circle];
  const side = circle === 0 ? 1 : -1;
  return Array.from({ length: 720 }, (_, i) => {
    const angle = ((i + 1) / 720) * 2 * Math.PI;
    return {
      x: x + LINE_RADIUS * Math.sin(angle),
      y: y - side * LINE_RADIUS * Math.cos(angle),
    };
  });
}
const [LEFT, RIGHT] = [0, 1] as const;

/** Slides a car along a line at one speed, without any physics. */
function follow(run: Run, line: Point[], speed: number) {
  let last: CarState | undefined;
  let left = 0;
  for (let i = 1; i < line.length; i++) {
    const [from, to] = [line[i - 1] as Point, line[i] as Point];
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const length = Math.hypot(dx, dy);
    for (; left < length; left += speed / STEPS_PER_SECOND) {
      const now = {
        x: from.x + (dx * left) / length,
        y: from.y + (dy * left) / length,
        heading: Math.atan2(dy, dx),
      } as CarState;
      if (last) run.step(last, now);
      last = now;
    }
    left -= length;
  }
  return run;
}

const near = (actual: number | undefined, wanted: number, within: number) =>
  assert.ok(
    actual !== undefined && Math.abs(actual - wanted) <= within,
    `${actual}, not ${wanted}`,
  );

test("the acceleration track is 75 m, with the nose 0.30 m before the line", () => {
  const [start, finish] = [ACCELERATION.gates.at(0), ACCELERATION.gates.at(-1)];
  near(start?.left.x, 0.3, 1e-9);
  near(finish?.left.x, 75.3, 1e-9);
});

test("the autocross keeps to the rules", () => {
  const timed = AUTOCROSS.lanes.slice(1, -1);
  const length = timed.reduce((sum, { line }) => sum + lengthOf(line), 0);
  assert.ok(length > 400 && length < 1500, `${length} m`);

  let straight = 0;
  for (const { line, halfWidth } of timed) {
    assert.ok(halfWidth * 2 >= 3);
    const [a, b, c] = [line[0], line[1], line[2]] as [Point, Point, Point];
    const turned = Math.abs(
      Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x),
    );
    straight = turned < 1e-9 ? straight + lengthOf(line) : 0;
    assert.ok(straight <= 80, `${straight} m straight`);
    if (turned < 1e-9) continue;
    // The outside of the bend has to be at least 9 m across.
    const radius = Math.hypot(b.x - a.x, b.y - a.y) / turned;
    assert.ok(2 * (radius + halfWidth) >= 9, `${radius} m radius`);
  }

  const slalom = AUTOCROSS.gates.filter((gate) => gate.slalom !== undefined);
  assert.ok(slalom.length >= 5);
  const middles = slalom.map(({ left, right }) => ({
    x: (left.x + right.x) / 2,
    y: (left.y + right.y) / 2,
  }));
  const gap = lengthOf(middles) / (middles.length - 1);
  assert.ok(gap >= 7.5 && gap <= 12, `cones ${gap} m apart`);
});

test("nothing stands on the track but the slalom cones", () => {
  for (const track of [ACCELERATION, AUTOCROSS]) {
    for (const cone of track.cones) {
      const off = Math.min(
        ...track.lanes.map(({ line }) => distanceTo(line, cone)),
      );
      if (off < 0.01) assert.equal(cone.colour, "orange");
      // Bends are measured to 1 m straight pieces, which cut inside by 1.7 cm.
      else assert.ok(off > 2 - 0.02, `${off} m from the middle`);
    }
  }
});

test("driving down the middle crosses every gate once, in order", () => {
  for (const track of [ACCELERATION, AUTOCROSS]) {
    const line = middle(track);
    const crossed: number[] = [];
    for (let i = 1; i < line.length; i++) {
      track.gates.forEach((gate, index) => {
        if (crossing(gate, line[i - 1] as Point, line[i] as Point)) {
          crossed.push(index);
        }
      });
    }
    assert.deepEqual(crossed, [...track.gates.keys()]);
  }
});

test("a gate only counts forwards, between its ends, and in the right place", () => {
  const gate: Gate = { left: { x: 5, y: 2 }, right: { x: 5, y: -2 } };
  const found = crossing(gate, { x: 4, y: 1 }, { x: 8, y: 1 });
  assert.deepEqual(found, { when: 0.25, across: 0.25 });
  assert.equal(crossing(gate, { x: 8, y: 1 }, { x: 4, y: 1 }), undefined);
  assert.equal(crossing(gate, { x: 4, y: 3 }, { x: 8, y: 3 }), undefined);
  assert.equal(crossing(gate, { x: 1, y: 1 }, { x: 4, y: 1 }), undefined);
});

test("75 m at a steady speed takes exactly as long as it should", () => {
  const line = [
    { x: -box.front, y: 0 },
    { x: 100, y: 0 },
  ];
  for (const speed of [7, 23.7, 31]) {
    const run = follow(new Run(ACCELERATION, box), line, speed);
    // The clock is finer than the 4 ms steps of the physics.
    near(run.result, 75 / speed, 1e-9);
    assert.equal(run.hit.size, 0);
  }
});

test("the skidpad time is the average of each circle's second lap", () => {
  const wayIn = [
    { x: 0, y: 0 },
    { x: 15, y: 0 },
  ];
  const wayOut = [{ x: 30, y: 0 }];
  const speed = 9;
  const run = follow(
    new Run(SKIDPAD, box),
    [
      ...wayIn,
      ...lap(RIGHT),
      ...lap(RIGHT),
      ...lap(LEFT),
      ...lap(LEFT),
      ...wayOut,
    ],
    speed,
  );
  assert.equal(run.hit.size, 0);
  assert.equal(run.offCourse, 0);
  near(run.result, (2 * Math.PI * LINE_RADIUS) / speed, 0.01);
});

test("the skidpad needs the right circle first", () => {
  const run = follow(
    new Run(SKIDPAD, box),
    [{ x: 0, y: 0 }, { x: 15, y: 0 }, ...lap(LEFT), ...lap(LEFT)],
    9,
  );
  assert.ok(run.isLost);
  assert.equal(run.result, undefined);
});

test("every cone that is touched adds its penalty once", () => {
  // Along the left row, close enough to take every cone with it.
  const line = [
    { x: -box.front, y: 1.4 },
    { x: 100, y: 1.4 },
  ];
  const run = follow(new Run(ACCELERATION, box), line, 20);
  const row = ACCELERATION.cones.filter(
    ({ x, y }) => y > 0 && y < 2.2 && x > -box.front - box.back && x < 101,
  );
  assert.ok(row.length > 15);
  assert.equal(run.hit.size, row.length);
  near(run.result, 75 / 20 + 2 * row.length, 1e-9);
});

test("a cone is hit by the side of the car but not by passing close", () => {
  const cone = { x: 20, y: 0, colour: "blue" } as const;
  const track = { ...ACCELERATION, cones: [cone] };
  for (const [gap, hits] of [
    [0.05, 1],
    [0.2, 0],
  ] as const) {
    const y = box.side + gap;
    const line = [
      { x: 0, y },
      { x: 50, y },
    ];
    assert.equal(follow(new Run(track, box), line, 20).hit.size, hits);
  }
});

test("leaving the track ends an acceleration run", () => {
  const line = [
    { x: -box.front, y: 0 },
    { x: 20, y: 0 },
    { x: 40, y: 6 },
    { x: 60, y: 0 },
    { x: 100, y: 0 },
  ];
  const run = follow(new Run(ACCELERATION, box), line, 15);
  assert.equal(run.counts, false);
  assert.equal(run.result, undefined);
});

test("one wheel on the track is enough", () => {
  // The left wheels are 0.6 m from the middle of the car, so they stay on.
  const at = (y: number) => [
    { x: -box.front, y: 0 },
    { x: 20, y },
    { x: 60, y },
    { x: 100, y: 0 },
  ];
  const drive = (y: number) => follow(new Run(ACCELERATION, box), at(y), 15);
  assert.equal(drive(-2.4).offCourse, 0);
  assert.equal(drive(-2.8).offCourse, 1);
});

/** Moves the middle of the track sideways, to weave by this much. */
function weave(side: (cone: number) => number): Point[] {
  const slalom = AUTOCROSS.gates.filter((gate) => gate.slalom !== undefined);
  const cones = slalom.map(({ left, right }) => ({
    x: (left.x + right.x) / 2,
    y: (left.y + right.y) / 2,
  }));
  const [first, last] = [cones[0], cones.at(-1)] as [Point, Point];
  const gap = lengthOf(cones) / (cones.length - 1);
  const [ux, uy] = [
    (last.x - first.x) / (gap * (cones.length - 1)),
    (last.y - first.y) / (gap * (cones.length - 1)),
  ];
  return middle(AUTOCROSS).map((point) => {
    const [dx, dy] = [point.x - first.x, point.y - first.y];
    const along = (dx * ux + dy * uy) / gap;
    const off = Math.abs(dy * ux - dx * uy);
    if (off > 0.01 || along < -1 || along > cones.length) return point;
    // Smoothly from one side to the other between cones.
    const cone = Math.floor(along);
    const share = (1 - Math.cos((along - cone) * Math.PI)) / 2;
    const at = (i: number) => (i < 0 || i >= cones.length ? 0 : side(i));
    const left = at(cone) * (1 - share) + at(cone + 1) * share;
    return { x: point.x - uy * left, y: point.y + ux * left };
  });
}

test("a slalom has to be woven through, on either side first", () => {
  for (const first of [1.3, -1.3]) {
    const line = weave((i) => (i % 2 ? -first : first));
    const run = follow(new Run(AUTOCROSS, box), line, 8);
    assert.equal(run.offCourse, 0);
    near(run.result, run.driven ?? 0, 0);
  }
  const straight = follow(
    new Run(AUTOCROSS, box),
    weave(() => 1.5),
    8,
  );
  assert.equal(straight.offCourse, 1, "one penalty for the whole slalom");
  assert.equal(straight.penalty, 10);
});

test("leaving the autocross costs 10 s, but most of it can't be missed out", () => {
  const line = weave((i) => (i % 2 ? -1.3 : 1.3));
  // Out over the edge at the start and back on a few metres later.
  const wide = line.map((point) =>
    point.x > 20 && point.x < 30 && Math.abs(point.y) < 0.01
      ? { x: point.x, y: 6 }
      : point,
  );
  const run = follow(new Run(AUTOCROSS, box), wide, 8);
  assert.equal(run.offCourse, 1);
  near(run.result, (run.driven ?? 0) + 10 + 2 * run.hit.size, 1e-9);

  const [start, end] = [line.slice(0, 40), line.slice(-80)];
  const cut = follow(new Run(AUTOCROSS, box), [...start, ...end], 8);
  assert.ok(cut.isLost);
  assert.equal(cut.result, undefined);
});

/**
 * Drives along a line like a person with a stick: looks ahead, and slows down
 * early enough for the bend that is coming.
 */
function driveAlong(line: Point[], run: Run, grip: number) {
  const drive = new Drive();
  const distance: number[] = [0];
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1] as Point, line[i] as Point];
    distance.push((distance[i - 1] ?? 0) + Math.hypot(b.x - a.x, b.y - a.y));
  }
  // How fast each point can be taken, from how sharply the line turns there.
  const limit = line.map((_, i) => {
    const [a, b, c] = [line[i - 4], line[i], line[i + 4]];
    if (!a || !b || !c) return 30;
    const turn =
      Math.atan2(c.y - b.y, c.x - b.x) - Math.atan2(b.y - a.y, b.x - a.x);
    const angle = Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
    const length = Math.hypot(c.x - a.x, c.y - a.y) / 2;
    return Math.min(30, Math.sqrt((grip * length) / Math.max(angle, 1e-3)));
  });
  let at = 0;
  let sideways = 0;
  for (let step = 0; !run.hasFinished; step++) {
    assert.ok(step < 120 * STEPS_PER_SECOND, "should get round");
    const { x, y, heading, speed, yawRate } = drive.state;
    const off = (i: number) => {
      const point = line[i];
      return point ? Math.hypot(point.x - x, point.y - y) : Infinity;
    };
    while (off(at + 1) <= off(at)) at++;
    const target = line.findIndex(
      (_, i) => (distance[i] ?? 0) > (distance[at] ?? 0) + 2.5 + speed * 0.3,
    );
    const aim = line[target] ?? (line.at(-1) as Point);
    const [dx, dy] = [aim.x - x, aim.y - y];
    const course = heading + Math.atan2(drive.state.left, drive.state.forward);
    const across = dy * Math.cos(course) - dx * Math.sin(course);
    const wanted = (2 * across * speed) / (dx * dx + dy * dy);
    let slowest = 30;
    for (let i = at; i < line.length; i++) {
      const ahead = (distance[i] ?? 0) - (distance[at] ?? 0);
      slowest = Math.min(
        slowest,
        Math.sqrt((limit[i] ?? 30) ** 2 + 14 * ahead),
      );
    }
    const over = speed - slowest;
    const before = drive.state;
    drive.step({
      steer: Math.max(
        -1,
        Math.min(1, wanted * 0.45 + (wanted - yawRate) * 0.4),
      ),
      throttle: Math.max(0, Math.min(0.6, -over * 0.5)),
      brake: Math.max(0, Math.min(0.8, over * 0.5)),
      keyboard: false,
    });
    run.step(before, drive.state);
    sideways = Math.max(sideways, Math.abs(drive.sideslip));
  }
  return sideways;
}

test("the autocross can be driven clean", () => {
  const run = new Run(AUTOCROSS, box);
  // Looking ahead cuts the weave short, so aim wider than the car needs to go.
  const line = weave((i) => (i % 2 ? -1.9 : 1.9));
  const sideways = driveAlong(line, run, 9);
  console.log(
    `autocross: ${run.driven?.toFixed(2)} s, ${run.hit.size} cones, ${run.offCourse} off`,
  );
  assert.equal(run.offCourse, 0);
  assert.equal(run.hit.size, 0);
  assert.ok(sideways < 0.3, `${sideways} rad sideways`);
  near(run.result, 40, 10);
});

test("holding the throttle key gives a clean acceleration run", () => {
  const run = new Run(ACCELERATION, box);
  const drive = new Drive();
  while (!run.hasFinished) {
    const before = drive.state;
    drive.step({ throttle: 1 });
    run.step(before, drive.state);
  }
  console.log(`acceleration: ${run.result?.toFixed(3)} s`);
  assert.equal(run.hit.size, 0);
  // The Rust tests time the same 75 m at 3.90 s at best and 4.13 s flat out.
  near(run.result, 4, 0.2);
});

test("best times last, and a broken or full store does no harm", () => {
  const kept = new Map<string, string>();
  const store = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
  const best = { seconds: 5.4, car: "Mine" };
  new BestTimes(store).set("skidpad", best);
  assert.deepEqual(new BestTimes(store).get("skidpad"), best);
  assert.equal(new BestTimes(store).get("autocross"), undefined);

  for (const text of ["{", "3", "[]", '"x"', '{"skidpad":{"seconds":"5"}}']) {
    kept.set("outlap.best", text);
    assert.equal(new BestTimes(store).get("skidpad"), undefined, text);
  }
  const full = new BestTimes({
    getItem: () => null,
    setItem: () => {
      throw new Error("full");
    },
  });
  full.set("skidpad", best);
  assert.deepEqual(full.get("skidpad"), best);
});
