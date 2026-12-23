// Tests for tracks drawn by the player.
import assert from "node:assert/strict";
import { test } from "node:test";
import { type Drawing, isDrawing, planOf, trackFrom } from "../src/drawing.ts";
import { idOf, OwnTracks, toTrack } from "../src/own-tracks.ts";
import { crossing, Run } from "../src/run.ts";
import { distanceTo, type Point, type Track } from "../src/track.ts";
import { box, driveAlong, seeded } from "./drive.ts";

const at = (x: number, y: number): Point => ({ x, y });
const drawing = (corners: Point[], more: Partial<Drawing> = {}): Drawing => ({
  kind: "drawing",
  name: "Test",
  width: 4,
  isLoop: false,
  corners,
  slaloms: [],
  ...more,
});
const LOOP = drawing(
  [at(60, 30), at(140, 30), at(180, 60), at(150, 110), at(90, 90), at(30, 80)],
  { isLoop: true },
);

const middle = (track: Track): Point[] =>
  track.lanes.flatMap(({ line }) => line.slice(1));

/** The gates crossed by following the middle of the track, in order. */
function gatesCrossed(track: Track): number[] {
  const line = middle(track);
  if (track.lanes[0]) line.unshift(track.lanes[0].line[0] as Point);
  const crossed: number[] = [];
  for (let i = 1; i < line.length; i++) {
    track.gates.forEach((gate, index) => {
      if (crossing(gate, line[i - 1] as Point, line[i] as Point)) {
        crossed.push(index);
      }
    });
  }
  return crossed;
}

const isClear = (track: Track) => {
  for (const cone of track.cones) {
    for (const { line, halfWidth } of track.lanes) {
      const off = distanceTo(line, cone);
      if (off > halfWidth - 0.05) continue;
      // Slaloms have cones down the middle, and where the track gets narrower
      // the first cones of the next piece stand inside the wider one.
      if (cone.colour === "orange" && off < 0.01) continue;
      if (halfWidth > 2 && off > 2 - 0.05) continue;
      assert.fail(`a ${cone.colour} cone ${off.toFixed(2)} m from the middle`);
    }
  }
};

test("a drawn line starts at its first corner and ends at its last", () => {
  const track = trackFrom(drawing([at(20, 20), at(80, 20), at(80, 70)]));
  assert.ok(track);
  // The car starts 6 m before the line, pointing at it.
  const [start, finish] = [track.gates[0], track.gates.at(-1)];
  assert.ok(start && finish);
  assert.ok(Math.abs((start.left.x + start.right.x) / 2 - 6) < 1e-9);
  assert.ok(Math.abs((start.left.y + start.right.y) / 2) < 1e-9);
  assert.ok(start.left.y > start.right.y);
  assert.ok(Math.abs((finish.left.x + finish.right.x) / 2 - 66) < 1e-9);
  assert.ok(Math.abs((finish.left.y + finish.right.y) / 2 - 50) < 1e-9);
  assert.deepEqual(gatesCrossed(track), [...track.gates.keys()]);
  isClear(track);
});

test("a loop finishes where it starts", () => {
  const track = trackFrom(LOOP);
  assert.ok(track);
  const [start, finish] = [track.gates[0], track.gates.at(-1)];
  for (const end of ["left", "right"] as const) {
    const [a, b] = [start?.[end], finish?.[end]] as [Point, Point];
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1e-6);
  }
  isClear(track);
});

test("a drawn loop with a slalom can be driven to the finish", () => {
  const track = trackFrom({ ...LOOP, slaloms: [4] });
  assert.ok(track);
  assert.ok(track.gates.some(({ slalom }) => slalom !== undefined));
  const line = middle(track);
  const run = new Run(track, box);
  // Once round and a little further, to get past the line. The line leads
  // straight over the slalom cones, so those are hit and the weave is missed.
  driveAlong(
    [at(-box.front, 0), at(6, 0), ...line, ...line.slice(0, 30)],
    run,
    8,
  );
  const { cones } = track;
  assert.ok([...run.hit].every((index) => cones[index]?.colour === "orange"));
  assert.equal(run.offCourse, 1);
  const plain = trackFrom(LOOP) as Track;
  const clean = new Run(plain, box);
  const round = middle(plain);
  driveAlong(
    [at(-box.front, 0), at(6, 0), ...round, ...round.slice(0, 30)],
    clean,
    8,
  );
  assert.equal(clean.hit.size, 0);
  assert.equal(clean.offCourse, 0);
});

test("what can't be driven is pointed out, and stops it", () => {
  const cases: [Drawing, RegExp][] = [
    [drawing([at(0, 0), at(30, 0), at(0, 3)]), /corner 2 is .* m across/],
    [
      drawing([at(0, 0), at(80, 0), at(80, 40), at(40, 40), at(40, -40)]),
      /too close together/,
    ],
    [
      drawing([at(0, 0), at(40, 0), at(40, 60)], { slaloms: [0] }),
      /slalom after corner 1 needs a straight of 30 m/,
    ],
    [
      drawing([at(0, 0), at(15, 0), at(60, 40), at(0, 60)], { isLoop: true }),
      /lines up after corner 1/,
    ],
    [{ ...LOOP, slaloms: [0] }, /can't be a slalom/],
  ];
  for (const [bad, message] of cases) {
    const problems = planOf(bad)?.problems.join(" ") ?? "";
    assert.match(problems, message);
    assert.equal(trackFrom(bad), undefined);
  }
});

test("breaking the rules of an event is only advice", () => {
  const long = drawing([at(0, 0), at(120, 0), at(120, 60)]);
  assert.match(planOf(long)?.advice.join() ?? "", /corner 1 is 108 m/);
  assert.ok(trackFrom(long));
  const loop = drawing([at(0, 0), at(130, 0), at(130, 60), at(0, 60)], {
    isLoop: true,
  });
  assert.equal(planOf(loop)?.advice.length, 2, "both long straights");
});

test("nothing is planned until there is a line to follow", () => {
  assert.equal(planOf(drawing([])), undefined);
  assert.equal(planOf(drawing([at(1, 1)])), undefined);
  assert.equal(planOf(drawing([at(1, 1), at(1, 1)])), undefined);
  const two = drawing([at(0, 0), at(50, 0)], { isLoop: true });
  assert.equal(planOf(two), undefined);
});

test("any drawing that is accepted makes a sound track", () => {
  const random = seeded(7);
  let accepted = 0;
  for (let i = 0; i < 1500; i++) {
    const count = 3 + Math.floor(random() * 6);
    const middle = at(120, 75);
    // Mostly round, so that a fair share of them don't cross themselves.
    const corners = Array.from({ length: count }, (_, index) => {
      const angle = ((index + random() * 0.8) / count) * 2 * Math.PI;
      const radius = 25 + random() * 45;
      return at(
        Math.round(middle.x + radius * Math.cos(angle)),
        Math.round(middle.y + radius * Math.sin(angle)),
      );
    });
    const track = trackFrom(
      drawing(corners, { isLoop: random() < 0.6, width: 3 + random() * 3 }),
    );
    if (!track) continue;
    accepted++;
    const numbers = JSON.stringify(track);
    assert.ok(!numbers.includes("null"), "every number is a real one");
    // Following the middle crosses each gate, and only when it is due. A loop
    // starts and finishes on the same line, so those two are left out.
    const wanted = [...track.gates.keys()].slice(1, -1);
    const crossed = gatesCrossed(track).filter((gate) => wanted.includes(gate));
    assert.deepEqual(crossed, wanted);
  }
  console.log(`${accepted} of 1500 random drawings could be driven`);
  assert.ok(accepted > 300);
});

test("only real drawings are read back from storage", () => {
  assert.ok(isDrawing(JSON.parse(JSON.stringify(LOOP))));
  for (const junk of [
    null,
    3,
    {},
    { ...LOOP, kind: "cones" },
    { ...LOOP, width: 1 },
    { ...LOOP, width: "4" },
    { ...LOOP, corners: [{ x: 1 }] },
    { ...LOOP, corners: [null] },
    { ...LOOP, corners: [at(1e9, 0)] },
    { ...LOOP, corners: Array(101).fill(at(0, 0)) },
    { ...LOOP, slaloms: ["1"] },
  ]) {
    assert.equal(isDrawing(junk), false, JSON.stringify(junk)?.slice(0, 60));
  }
});

test("own tracks keep their place, name and best times when changed", () => {
  const kept = new Map<string, string>();
  const store = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
  const tracks = new OwnTracks(store);
  assert.equal(tracks.freeName("My track"), "My track");
  for (const name of ["My track", "Second"]) tracks.save({ ...LOOP, name });
  assert.equal(tracks.freeName("My track"), "My track 2");

  tracks.save({ ...LOOP, name: "Renamed" }, "My track");
  const names = new OwnTracks(store).saved.map(({ name }) => name);
  assert.deepEqual(names, ["Renamed", "Second"]);

  // Best times go by this, so a new name keeps them and a new shape doesn't.
  assert.equal(idOf(LOOP), idOf({ ...LOOP, name: "Other" }));
  assert.notEqual(idOf(LOOP), idOf({ ...LOOP, width: 5 }));
  assert.equal(toTrack(LOOP)?.id, idOf(LOOP));
  const broken = { kind: "cones", name: "Broken", text: "blue,0,0" } as const;
  assert.equal(toTrack(broken), undefined);
});
