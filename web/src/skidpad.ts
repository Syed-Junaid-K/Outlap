// The skidpad from the Formula Student rules, D 4. The car drives in between the
// two circles, goes twice round the right one, then twice round the left.
import { type Cone, gateAt, type Point, type Track } from "./track.ts";

export const LANE_WIDTH = 3;
const INNER_RADIUS = 15.25 / 2;
const OUTER_RADIUS = 21.25 / 2;
/** Middle of the lane. */
export const LINE_RADIUS = (INNER_RADIUS + OUTER_RADIUS) / 2;

/** Room to get up to speed before the circles, m. */
const RUN_UP = 15;

/** Left circle, then right. The start and finish line joins them. */
export const CIRCLE_CENTRES: [Point, Point] = [
  { x: RUN_UP, y: 18.25 / 2 },
  { x: RUN_UP, y: -18.25 / 2 },
];

/**
 * The rules give the number of cones on each circle but not where each one
 * goes, so they are spread evenly. The outer ones leave the lane in and out open.
 */
export const CONES: Cone[] = CIRCLE_CENTRES.flatMap((centre, index) => {
  const side = index === 0 ? 1 : -1;
  // Angles are measured from the side facing away from the other circle.
  const place = (radius: number, angle: number, colour: Cone["colour"]) => ({
    x: centre.x + radius * Math.sin(angle),
    y: centre.y + side * radius * Math.cos(angle),
    colour,
  });
  const inner = Array.from({ length: 17 }, (_, i) =>
    place(INNER_RADIUS, (i / 17) * 2 * Math.PI, side > 0 ? "blue" : "yellow"),
  );
  // The outer row ends where its circle meets the edge of the lane.
  const last =
    Math.PI - Math.acos((side * centre.y - LANE_WIDTH / 2) / OUTER_RADIUS);
  const outer = Array.from({ length: 13 }, (_, i) =>
    place(OUTER_RADIUS, (i / 6 - 1) * last, side > 0 ? "yellow" : "blue"),
  );
  return [...inner, ...outer];
});

function circle(centre: Point, radius: number): Point[] {
  return Array.from({ length: 97 }, (_, i) => ({
    x: centre.x + radius * Math.cos((i / 96) * 2 * Math.PI),
    y: centre.y + radius * Math.sin((i / 96) * 2 * Math.PI),
  }));
}

const halfWidth = LANE_WIDTH / 2;
const line = gateAt({ x: RUN_UP, y: 0 }, 0, halfWidth);
// Halfway round each circle, where the car is heading back the way it came.
// Without these, crossing the line on the spot would count as a lap.
const [left, right] = CIRCLE_CENTRES.map(({ x, y }) =>
  gateAt({ x, y: 2 * y }, Math.PI, halfWidth),
) as [typeof line, typeof line];

export const SKIDPAD: Track = {
  id: "skidpad",
  name: "Skidpad",
  cones: CONES,
  markings: [
    ...CIRCLE_CENTRES.map((centre) => circle(centre, INNER_RADIUS)),
    [
      { x: RUN_UP, y: halfWidth },
      { x: RUN_UP, y: -halfWidth },
    ],
  ],
  lanes: [
    {
      line: [
        { x: -5, y: 0 },
        { x: RUN_UP + 40, y: 0 },
      ],
      halfWidth,
    },
    ...CIRCLE_CENTRES.map((centre) => ({
      line: circle(centre, LINE_RADIUS),
      halfWidth,
    })),
  ],
  gates: [line, right, line, right, line, left, line, left, line],
  // The second lap of each circle.
  timed: [
    [2, 4],
    [6, 8],
  ],
  maySkip: 0,
  conePenalty: 0.2,
  offCoursePenalty: null,
  hints: [
    "Drive in between the circles, then go right.",
    ...Array(2).fill("Right circle, first lap. This one isn't timed."),
    ...Array(2).fill("Right circle, second lap. On the clock."),
    ...Array(2).fill("Now the left circle. This lap isn't timed."),
    ...Array(2).fill("Left circle, second lap. On the clock."),
  ],
};
