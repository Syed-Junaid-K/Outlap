// The skidpad from the Formula Student rules, D 4.1. The car starts at x = 0,
// y = 0 pointing along x, and drives in between the two circles.

export const LANE_WIDTH = 3;
export const INNER_RADIUS = 15.25 / 2;
const OUTER_RADIUS = 21.25 / 2;
/** Middle of the lane. */
export const LINE_RADIUS = (INNER_RADIUS + OUTER_RADIUS) / 2;

/** Room to get up to speed before the circles, m. */
const RUN_UP = 20;

export interface Point {
  x: number;
  y: number;
}

/** Left circle, then right. The start and finish line joins them. */
export const CIRCLE_CENTRES: [Point, Point] = [
  { x: RUN_UP, y: 18.25 / 2 },
  { x: RUN_UP, y: -18.25 / 2 },
];

export interface Cone extends Point {
  /** Blue on the driver's left and yellow on the right, as at events. */
  colour: "blue" | "yellow";
}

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
