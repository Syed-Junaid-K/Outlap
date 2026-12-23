// What a track is, and how one is laid out from straights and bends.
//
// Every track is in metres, with the front of the car starting at x = 0, y = 0
// and pointing along x. y is to the driver's left.

export interface Point {
  x: number;
  y: number;
}

export interface Cone extends Point {
  /**
   * Blue on the driver's left and yellow on the right, as at events. Orange
   * marks the start, the finish and the cones to weave between.
   */
  colour: "blue" | "yellow" | "orange";
}

/** A line across the track that the car has to cross, going forwards. */
export interface Gate {
  /** Its ends, as the driver sees them. */
  left: Point;
  right: Point;
  /** Which slalom the cone in the middle belongs to, if there is one. */
  slalom?: number;
}

/** A piece of the track surface: everywhere this close to the line. */
export interface Lane {
  line: Point[];
  halfWidth: number;
}

export interface Track {
  id: string;
  name: string;
  cones: Cone[];
  /** Lines painted on the ground. */
  markings: Point[][];
  lanes: Lane[];
  /** To be crossed in this order. The first is the start, the last the finish. */
  gates: Gate[];
  /** Pairs of gates to time between. The run's time is the average of these. */
  timed: [from: number, to: number][];
  /** How many gates a car that left the track may miss when it comes back. */
  maySkip: number;
  /** Seconds added for a cone that is knocked over or moved. */
  conePenalty: number;
  /** Seconds added for leaving the track. Null if that ends the run. */
  offCoursePenalty: number | null;
  /** What to tell the driver on the way to each gate. The last one stays. */
  hints: string[];
}

/** One stretch of track. Turns are in degrees, positive to the left. */
export type Piece = (
  | {
      straight: number /** Gap between cones to weave between. */;
      slalom?: number;
    }
  | { radius: number; turn: number }
) & { width?: number };

const DEFAULT_WIDTH = 4;
/** Cones further apart than this in a bend stop looking like an edge, m. */
const CONE_GAP = { straight: 5, bend: 3 };
/** Close enough together that cutting a corner misses some, m. */
const GATE_GAP = 10;
/**
 * How far gates reach past the edge of the track, m. The car is still on it
 * while one wheel is, and by then its nose can be this far out.
 */
const GATE_MARGIN = 1;

/** A gate straight across the track at `at`, for a car heading that way. */
export function gateAt(at: Point, heading: number, halfWidth: number): Gate {
  const reach = halfWidth + GATE_MARGIN;
  const [dx, dy] = [-Math.sin(heading) * reach, Math.cos(heading) * reach];
  return {
    left: { x: at.x + dx, y: at.y + dy },
    right: { x: at.x - dx, y: at.y - dy },
  };
}

/** `count` + 1 points spread evenly from 0 to 1. */
const evenly = (count: number) =>
  Array.from({ length: count + 1 }, (_, i) => i / count);

/**
 * Joins the pieces up from `begin`, heading along x. The first piece leads up
 * to the start line and the last one is for slowing down after the finish.
 */
export function layOut(
  begin: Point,
  pieces: Piece[],
): Pick<Track, "cones" | "markings" | "lanes" | "gates"> {
  const cones: Cone[] = [];
  const markings: Point[][] = [];
  const lanes: Lane[] = [];
  const gates: Gate[] = [];
  let [at, heading] = [begin, 0];

  pieces.forEach((piece, index) => {
    const [start, before] = [at, heading];
    const halfWidth = (piece.width ?? DEFAULT_WIDTH) / 2;
    const bend = "radius" in piece ? piece : undefined;
    const side = Math.sign(bend?.turn ?? 0);
    const angle = ((bend?.turn ?? 0) * Math.PI) / 180;
    const length =
      "straight" in piece ? piece.straight : piece.radius * Math.abs(angle);

    const headingAt = (share: number) => before + angle * share;
    /** The point this share of the way along, and this far to the left. */
    const pointAt = (share: number, left: number): Point => {
      const now = headingAt(share);
      const [sin, cos] = [Math.sin(now), Math.cos(now)];
      if (!bend) {
        const along = length * share;
        return {
          x: start.x + along * cos - left * sin,
          y: start.y + along * sin + left * cos,
        };
      }
      // Both the line and its edges are circles round the same centre.
      const { radius } = bend;
      const out = side * radius - left;
      return {
        x: start.x - side * radius * Math.sin(before) + out * sin,
        y: start.y + side * radius * Math.cos(before) - out * cos,
      };
    };
    const addGate = (share: number, slalom?: number) => {
      const gate = gateAt(pointAt(share, 0), headingAt(share), halfWidth);
      gates.push(slalom === undefined ? gate : { ...gate, slalom });
    };
    /** A line across the track with two orange cones at each end. */
    const addTimingLine = () => {
      markings.push([pointAt(1, halfWidth), pointAt(1, -halfWidth)]);
      for (const past of [0.15, 0.45]) {
        for (const left of [halfWidth + past, -halfWidth - past]) {
          cones.push({ ...pointAt(1, left), colour: "orange" });
        }
      }
    };

    const steps = evenly(Math.ceil(length));
    lanes.push({ line: steps.map((share) => pointAt(share, 0)), halfWidth });
    for (const left of [halfWidth, -halfWidth]) {
      markings.push(steps.map((share) => pointAt(share, left)));
      const edge = bend
        ? (length * (bend.radius - side * left)) / bend.radius
        : length;
      const gap = bend ? CONE_GAP.bend : CONE_GAP.straight;
      // The last cone is left to the next piece, which starts with it.
      for (const share of evenly(Math.ceil(edge / gap)).slice(0, -1)) {
        const colour = left > 0 ? "blue" : "yellow";
        cones.push({ ...pointAt(share, left), colour });
      }
    }

    const gap = "straight" in piece ? piece.slalom : undefined;
    if (index === 0) {
      addGate(1);
      addTimingLine();
    } else if (index < pieces.length - 1) {
      if (gap) {
        for (let along = gap; along < length; along += gap) {
          addGate(along / length, index);
          cones.push({ ...pointAt(along / length, 0), colour: "orange" });
        }
        addGate(1);
      } else {
        for (const share of evenly(Math.ceil(length / GATE_GAP)).slice(1)) {
          addGate(share);
        }
      }
      if (index === pieces.length - 2) addTimingLine();
    }
    at = pointAt(1, 0);
    heading = headingAt(1);
  });
  return { cones, markings, lanes, gates };
}

/** Distance from a point to the line through these points. */
export function distanceTo(line: Point[], { x, y }: Point): number {
  let nearest = Number.POSITIVE_INFINITY;
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1] as Point, line[i] as Point];
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const along = ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy);
    const t = Math.min(Math.max(along, 0), 1);
    nearest = Math.min(nearest, Math.hypot(a.x + t * dx - x, a.y + t * dy - y));
  }
  return nearest;
}

export const isOnTrack = (track: Track, point: Point): boolean =>
  track.lanes.some(
    ({ line, halfWidth }) => distanceTo(line, point) <= halfWidth,
  );
