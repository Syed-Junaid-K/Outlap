// Tests for tracks loaded from a cone file.
//
// The files are made here from drawn tracks, so the right answer is known. The
// real maps this was tried on belong to other projects and aren't in the repo.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ConeFileError, readCones, trackFromCones } from "../src/cone-file.ts";
import { type Drawing, trackFrom } from "../src/drawing.ts";
import { Run } from "../src/run.ts";
import { SKIDPAD } from "../src/skidpad.ts";
import type { Point, Track } from "../src/track.ts";
import { TRACKS } from "../src/tracks.ts";
import { box, driveAlong, seeded } from "./drive.ts";

const HEADER = "tag,x,y,direction,x_variance,y_variance,xy_covariance";

const middleOf = ({ left, right }: { left: Point; right: Point }) => ({
  x: (left.x + right.x) / 2,
  y: (left.y + right.y) / 2,
});

/** Writes a track the way the simulators do, with its cones in any order. */
function toFile(track: Track, random: () => number, wobble = 0): string[] {
  // Theirs has a big orange cone at each end of the line and one just past it.
  const lines = [track.gates[0], track.gates.at(-1)].map((gate) =>
    middleOf(gate as Track["gates"][number]),
  );
  return track.cones
    .map(({ x, y, colour }) => {
      const isLine = lines.some(
        (line) => Math.hypot(line.x - x, line.y - y) < track.lanes.length + 5,
      );
      const tag =
        colour === "orange" ? (isLine ? "big_orange" : "orange") : colour;
      const near = (value: number) =>
        (value + (random() - 0.5) * wobble).toFixed(3);
      return { order: random(), row: `${tag},${near(x)},${near(y)},0,0,0,0` };
    })
    .sort((a, b) => a.order - b.order)
    .map(({ row }) => row);
}

const LOOP: Drawing = {
  kind: "drawing",
  name: "Loop",
  width: 4,
  isLoop: true,
  corners: [
    [60, 30],
    [140, 30],
    [180, 60],
    [150, 110],
    [90, 90],
    [30, 80],
  ].map(([x = 0, y = 0]) => ({ x, y })),
  slaloms: [],
};
const loop = trackFrom(LOOP) as Track;

const lengthOf = (gates: Track["gates"]) =>
  gates.slice(1).reduce((sum, gate, i) => {
    const [a, b] = [middleOf(gates[i] as typeof gate), middleOf(gate)];
    return sum + Math.hypot(b.x - a.x, b.y - a.y);
  }, 0);

test("a loop is found again from nothing but its cones", () => {
  const text = [HEADER, ...toFile(loop, seeded(1))].join("\n");
  const found = trackFromCones("Loop", text);
  assert.equal(found.cones.length, loop.cones.length);
  const [start, line] = [found.gates[0], loop.gates[0]] as Track["gates"];
  assert.ok(start && line);
  const [a, b] = [middleOf(start), middleOf(line)];
  assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 0.5, "the same start line");
  const finish = middleOf(found.gates.at(-1) as typeof start);
  assert.ok(Math.hypot(a.x - finish.x, a.y - finish.y) < 1e-6);
  const share = lengthOf(found.gates) / lengthOf(loop.gates);
  assert.ok(Math.abs(share - 1) < 0.03, `${share} of the length`);
});

test("a loaded track can be driven clean", () => {
  const track = trackFromCones("Loop", toFile(loop, seeded(2)).join("\r\n"));
  const line = track.lanes.slice(0, -1).flatMap(({ line }) => line.slice(1));
  const run = new Run(track, box);
  driveAlong([{ x: -1.4, y: 0 }, ...line, ...line.slice(0, 30)], run, 7);
  assert.equal(run.hit.size, 0);
  assert.equal(run.offCourse, 0);
  assert.ok(run.result !== undefined && run.result > 20 && run.result < 60);
});

test("random loops are found again, with cones put out by hand", () => {
  const random = seeded(3);
  let [tried, found] = [0, 0];
  while (tried < 60) {
    const count = 4 + Math.floor(random() * 4);
    const corners = Array.from({ length: count }, (_, index) => {
      const angle = ((index + random() * 0.6) / count) * 2 * Math.PI;
      const radius = 35 + random() * 35;
      return {
        x: Math.round(120 + radius * Math.cos(angle)),
        y: Math.round(75 + radius * Math.sin(angle)),
      };
    });
    const track = trackFrom({ ...LOOP, corners, width: 3 + random() * 2 });
    if (!track) continue;
    tried++;
    // Up to 20 cm off, which is how closely cones are mapped in real life.
    const text = toFile(track, random, 0.4).join("\n");
    try {
      const { gates } = trackFromCones("Loop", text);
      const share = lengthOf(gates) / lengthOf(track.gates);
      if (Math.abs(share - 1) < 0.05) found++;
    } catch (error) {
      if (!(error instanceof ConeFileError)) throw error;
    }
  }
  console.log(`${found} of ${tried} random loops were found again`);
  assert.ok(found >= 57);
});

test("a track with two ends starts and finishes at its orange cones", () => {
  const autocross = TRACKS[2] as Track;
  const found = trackFromCones("A", toFile(autocross, seeded(4)).join("\n"));
  for (const end of [0, -1]) {
    const [a, b] = [found, autocross].map((track) =>
      middleOf(track.gates.at(end) as Track["gates"][number]),
    ) as [Point, Point];
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 1, `end ${end}`);
  }
});

test("the car starts where the file says, wherever that is", () => {
  // The same track turned by 130 degrees and moved.
  const [sin, cos] = [Math.sin(2.27), Math.cos(2.27)];
  const moved = toFile(loop, seeded(5)).map((row) => {
    const [tag, x, y] = row.split(",") as [string, string, string];
    const [a, b] = [Number(x), Number(y)];
    return `${tag},${a * cos - b * sin + 70},${a * sin + b * cos - 40}`;
  });
  const track = trackFromCones(
    "Moved",
    ["car_start,70,-40,2.27", ...moved].join("\n"),
  );
  const start = middleOf(track.gates[0] as Track["gates"][number]);
  assert.ok(Math.abs(start.x - 6) < 0.5 && Math.abs(start.y) < 0.2);
  // With nothing to say where the car is, it finds a place on the track.
  const lost = trackFromCones("Lost", moved.join("\n"));
  const share = lengthOf(lost.gates) / lengthOf(loop.gates);
  assert.ok(Math.abs(share - 1) < 0.05, `${share} of the length`);
});

test("lines that aren't cones are left out, and named", () => {
  const text = [
    HEADER,
    "blue,1,2,0",
    "",
    " Yellow , 1 , -2 ,0",
    "midpoint,1,0,0",
    "<b>x</b>,1,0",
    "big_orange,3,2",
    "constructor,1,1",
  ].join("\n");
  const { cones, big, start, skipped } = readCones(text);
  assert.deepEqual(
    cones.map(({ colour }) => colour),
    ["blue", "yellow", "orange"],
  );
  assert.equal(big.length, 1);
  assert.equal(start, undefined);
  assert.deepEqual(skipped, ["midpoint", "<b>x</b>", "constructor"]);
});

test("a file that can't be used says why", () => {
  const rows = toFile(loop, seeded(6));
  const scaled = (by: number) =>
    rows.map((row) => {
      const [tag, x, y] = row.split(",");
      return `${tag},${Number(x) * by},${Number(y) * by}`;
    });
  const skidpad = toFile(SKIDPAD, seeded(7));
  const cases: [string[], RegExp][] = [
    [[], /needs blue cones/],
    [["hello there"], /needs blue cones/],
    [["blue,1,2", "blue,3,2"], /needs blue cones/],
    [["blue,1,2", "yellow,1"], /Line 2 needs an x and a y/],
    [["blue,1,2", "yellow,1,abc"], /Line 2 needs an x and a y/],
    [["blue,1,2", "yellow,1e9,0"], /Line 2 needs an x and a y/],
    [scaled(10), /m wide.*in metres/],
    [scaled(0.1), /m wide.*in metres/],
    [["blue,50,2", "yellow,50,-2"], /no track in front of the car/],
    [skidpad, /isn't clear/],
    [Array(3001).fill("blue,1,2"), /more than 3000 cones/],
  ];
  for (const [lines, message] of cases) {
    assert.throws(
      () => trackFromCones("Bad", lines.join("\n")),
      (error) => error instanceof ConeFileError && message.test(error.message),
      String(message),
    );
  }
});
