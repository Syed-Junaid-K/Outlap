// Turns a line drawn from corner to corner into a track.
//
// Each corner is rounded into a bend that fits between its neighbours, so a
// drawing is laid out from straights and bends like the built-in tracks.
import {
  AUTOCROSS_RULES,
  type Lane,
  type Layout,
  layOut,
  moveTo,
  type Piece,
  type Point,
  type Track,
} from "./track.ts";

export interface Drawing {
  kind: "drawing";
  name: string;
  /** Metres between the two rows of cones. */
  width: number;
  /** Whether the last corner leads back to the first. */
  isLoop: boolean;
  corners: Point[];
  /** Straights with cones to weave between, by the corner they start from. */
  slaloms: number[];
}

/** A drawing worked out, in the same axes as its corners. */
export interface Plan {
  layout: Layout;
  /** The start line, and which way the car crosses it. */
  start: Point & { heading: number };
  /** Metres from start to finish. */
  length: number;
  /** What has to change before it can be driven. */
  problems: string[];
  /** Where it breaks the rules of a real event. It can still be driven. */
  advice: string[];
}

export const MAX_CORNERS = 100;
export const WIDTHS: [least: number, most: number] = [3, 10];
/** Furthest a corner can be from the middle of the drawing, m. */
const FURTHEST = 1000;

const SLALOM = { gap: 10, width: 6, shortest: 30 };
const LEAD_IN = 11;
const RUN_OFF = 25;
/** How far behind the line the car starts, m. In a loop it needs a straight. */
const STAGING = 6;
const START_STRAIGHT = 12;
/** Bends start this far from their corner if there is room, m. */
const REACH = 12;
/** Sharp corners start sooner, to keep at least this radius, m. */
const RADIUS = 9;
/** D 1.1.10: cars have to be able to turn round in a circle this wide, m. */
const TURNING_CIRCLE = 9;
/** Gates stick out this far past the cones, so the lanes can't be closer, m. */
const LANE_GAP = 1;

export function isDrawing(value: unknown): value is Drawing {
  const { kind, name, width, isLoop, corners, slaloms } = (value ??
    {}) as Partial<Drawing>;
  const isPlace = (at: unknown) =>
    Number.isFinite(at) && Math.abs(at as number) <= FURTHEST;
  return (
    kind === "drawing" &&
    typeof name === "string" &&
    typeof isLoop === "boolean" &&
    Number.isFinite(width) &&
    (width as number) >= WIDTHS[0] &&
    (width as number) <= WIDTHS[1] &&
    Array.isArray(corners) &&
    corners.length <= MAX_CORNERS &&
    corners.every((corner) => isPlace(corner?.x) && isPlace(corner?.y)) &&
    Array.isArray(slaloms) &&
    slaloms.every(Number.isInteger)
  );
}

/** Undefined until there is a line to follow. */
export function planOf(drawing: Drawing): Plan | undefined {
  const { corners, isLoop, width } = drawing;
  const count = corners.length;
  if (count < (isLoop ? 3 : 2)) return undefined;
  const corner = (index: number) => corners[index % count] as Point;

  const legs = Array.from({ length: isLoop ? count : count - 1 }, (_, i) => {
    const [from, to] = [corner(i), corner(i + 1)];
    return {
      length: Math.hypot(to.x - from.x, to.y - from.y),
      heading: Math.atan2(to.y - from.y, to.x - from.x),
    };
  });
  const same = legs.findIndex(({ length }) => length < 1);
  if (same >= 0) return undefined;

  const problems: string[] = [];
  const advice: string[] = [];

  /** `reach` is how much of the straights on both sides the bend uses up. */
  const bends = corners.map((_, index) => {
    const before = legs[isLoop ? (index + count - 1) % count : index - 1];
    const after = legs[index];
    if (!before || !after) return { turn: 0, reach: 0, radius: 0 };
    const change = after.heading - before.heading;
    const turn = Math.atan2(Math.sin(change), Math.cos(change));
    const tangent = Math.tan(Math.abs(turn) / 2);
    if (tangent < 1e-3) return { turn: 0, reach: 0, radius: 0 };
    const room = Math.min(before.length, after.length) / 2;
    const reach = Math.min(room, Math.max(REACH, RADIUS * tangent));
    const radius = reach / tangent;
    const across = 2 * radius + width;
    if (across < TURNING_CIRCLE) {
      problems.push(
        `The bend at corner ${index + 1} is ${across.toFixed(1)} m across. A car needs ${TURNING_CIRCLE} m, so give it more room.`,
      );
    }
    return { turn: (turn * 180) / Math.PI, reach, radius };
  });
  const reachAt = (index: number) => bends[index % count]?.reach ?? 0;
  const straights = legs.map(({ length }, index) =>
    // Exactly nothing would leave no line to put the cones along.
    Math.max(length - reachAt(index) - reachAt(index + 1), 0.01),
  );

  straights.forEach((length, index) => {
    if (length <= 80) return;
    advice.push(
      `The straight after corner ${index + 1} is ${length.toFixed(0)} m. At events they are 80 m at most.`,
    );
  });

  const straight = (index: number): Piece[] => {
    const length = straights[index] ?? 0;
    if (!drawing.slaloms.includes(index)) {
      return length > 0.01 ? [{ straight: length, width }] : [];
    }
    if (length < SLALOM.shortest) {
      problems.push(
        `The slalom after corner ${index + 1} needs a straight of ${SLALOM.shortest} m. It has ${length.toFixed(0)} m.`,
      );
    }
    return [
      {
        straight: length,
        slalom: SLALOM.gap,
        width: Math.max(width, SLALOM.width),
      },
    ];
  };
  const bend = (index: number): Piece[] => {
    const { turn, radius } = bends[index] ?? { turn: 0, radius: 0 };
    return turn === 0 ? [] : [{ radius, turn, width }];
  };

  const { heading } = legs[0] as (typeof legs)[number];
  const along = (distance: number) => ({
    x: corner(0).x + distance * Math.cos(heading),
    y: corner(0).y + distance * Math.sin(heading),
    heading,
  });
  const pieces: Piece[] = [];
  let start = along(0);
  if (isLoop) {
    const first = straights[0] as number;
    if (first < START_STRAIGHT) {
      problems.push(
        `The car lines up after corner 1, so that straight has to be ${START_STRAIGHT} m. It has ${first.toFixed(0)} m.`,
      );
    }
    if (drawing.slaloms.includes(0)) {
      problems.push("The start is on this straight, so it can't be a slalom.");
    }
    const before = Math.min(first * 0.8, 10);
    start = along(reachAt(0) + before);
    pieces.push({ straight: first - before, width });
    for (let i = 1; i < count; i++) pieces.push(...bend(i), ...straight(i));
    pieces.push(...bend(0), { straight: before, width });
  } else {
    pieces.push({ straight: LEAD_IN, width });
    legs.forEach((_, i) => {
      pieces.push(...bend(i), ...straight(i));
    });
    pieces.push({ straight: RUN_OFF, width });
  }

  const layout = layOut(isLoop ? start : along(-LEAD_IN), pieces, {
    isLoop,
    heading,
  });
  const timed = isLoop ? pieces : pieces.slice(1, -1);
  const length = timed.reduce(
    (sum, piece) =>
      sum +
      ("straight" in piece
        ? piece.straight
        : (piece.radius * Math.abs(piece.turn) * Math.PI) / 180),
    0,
  );
  if (length >= 1500) {
    advice.push("At events a lap is shorter than 1500 m.");
  }
  const clash = findClash(layout.lanes, isLoop);
  if (clash) {
    const distances = corners.map(({ x, y }) =>
      Math.hypot(x - clash.x, y - clash.y),
    );
    const nearest = distances.indexOf(Math.min(...distances)) + 1;
    problems.push(
      `Two parts of the track are too close together near corner ${nearest}.`,
    );
  }
  return { layout, start, length, problems, advice };
}

/** Somewhere the track runs into itself, if it does. */
function findClash(lanes: Lane[], isLoop: boolean): Point | undefined {
  const places: (Point & { along: number; halfWidth: number })[] = [];
  let total = 0;
  for (const { line, halfWidth } of lanes) {
    line.forEach((point, index) => {
      const last = line[index - 1];
      if (last) total += Math.hypot(point.x - last.x, point.y - last.y);
      // Every other point is about 2 m apart, which is close enough.
      if (index % 2 === 0) places.push({ ...point, along: total, halfWidth });
    });
  }
  return places.find((a, index) =>
    places.slice(index + 1).some((b) => {
      const least = a.halfWidth + b.halfWidth + LANE_GAP;
      const apart = b.along - a.along;
      const along = isLoop ? Math.min(apart, total - apart) : apart;
      return along > 2 * least && Math.hypot(a.x - b.x, a.y - b.y) < least;
    }),
  );
}

/** The track to drive, or undefined if the drawing still has problems. */
export function trackFrom(drawing: Drawing): Track | undefined {
  const plan = planOf(drawing);
  if (!plan || plan.problems.length > 0) return undefined;
  const { x, y, heading } = plan.start;
  const front = {
    x: x - STAGING * Math.cos(heading),
    y: y - STAGING * Math.sin(heading),
    heading,
  };
  return moveTo(front, {
    id: "",
    name: drawing.name,
    ...plan.layout,
    timed: [[0, plan.layout.gates.length - 1]],
    ...AUTOCROSS_RULES,
    hints: ["The clock starts at the line.", ""],
  });
}
