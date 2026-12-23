// Reads a cone file and works out where the track goes.
//
// The format is the one the FSDS and EUFS simulators share: a CSV with a line
// for each cone, starting with tag, x and y in metres. The car starts at the
// car_start line, or at 0, 0 pointing along x if there isn't one.
//
// The file has no route in it. It is found like a driver would find it: from
// where the car is, go between the nearest blue cone on the left and yellow cone
// on the right, and keep going.
import {
  AUTOCROSS_RULES,
  type Cone,
  type Gate,
  gateAt,
  type Lane,
  moveTo,
  nearestOn,
  type Point,
  type Track,
} from "./track.ts";

const MOST_CONES = 3000;
/** Furthest a cone can be from 0, 0 in m. */
const FURTHEST = 2000;

const COLOURS: Record<string, Cone["colour"]> = {
  blue: "blue",
  yellow: "yellow",
  orange: "orange",
  big_orange: "orange",
};

interface Pose extends Point {
  heading: number;
}

interface Contents {
  cones: Cone[];
  /** The cones at the start line. */
  big: Point[];
  start: Pose | undefined;
  /** Kinds of line that aren't cones, and were left out. */
  skipped: string[];
}

/** Something wrong with the file, in words for the player. */
export class ConeFileError extends Error {}

export function readCones(text: string): Contents {
  const cones: Cone[] = [];
  const big: Point[] = [];
  const skipped = new Set<string>();
  let start: Pose | undefined;
  text.split(/\r?\n/).forEach((line, index) => {
    const cells = line.split(",").map((cell) => cell.trim());
    const tag = (cells[0] ?? "").toLowerCase();
    // Some files name their columns in the first line and some don't.
    if (line.trim() === "" || tag === "tag") return;
    const isStart = tag === "car_start";
    const colour = Object.hasOwn(COLOURS, tag) ? COLOURS[tag] : undefined;
    if (!isStart && !colour) {
      // Simulators also note down things like the middle of the track.
      skipped.add(tag.slice(0, 20));
      return;
    }
    const [x, y] = [cells[1], cells[2]].map((cell) =>
      cell ? Number(cell) : Number.NaN,
    ) as [number, number];
    if (!(Math.abs(x) <= FURTHEST && Math.abs(y) <= FURTHEST)) {
      throw new ConeFileError(
        `Line ${index + 1} needs an x and a y in metres, no more than ${FURTHEST} either way.`,
      );
    }
    if (isStart) {
      const heading = Number(cells[3] ?? 0);
      start = { x, y, heading: Number.isFinite(heading) ? heading : 0 };
    } else if (colour) {
      cones.push({ x, y, colour });
      if (tag === "big_orange") big.push({ x, y });
    }
    if (cones.length > MOST_CONES) {
      throw new ConeFileError(`It has more than ${MOST_CONES} cones.`);
    }
  });
  return { cones, big, start, skipped: [...skipped] };
}

/** A blue cone and the yellow one across from it, and which way they lead. */
interface Pair extends Pose {
  blue: Point;
  yellow: Point;
  width: number;
}

const angleBetween = (a: number, b: number) =>
  Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** Rules allow lanes from 3 m, but cones aren't always put out exactly. */
const WIDTHS = { least: 2, most: 10 };
/** Furthest from one pair to the next, m. There can be none near the start. */
const LONGEST_STEP = 14;

/** Every way of putting a blue cone on the left and a yellow one on the right. */
function pairUp(cones: Cone[]): Pair[] {
  const blues = cones.filter(({ colour }) => colour === "blue");
  const yellows = cones.filter(({ colour }) => colour === "yellow");
  if (blues.length === 0 || yellows.length === 0) {
    throw new ConeFileError(
      "It needs blue cones on the left of the track and yellow ones on the right.",
    );
  }
  // Checked first, because positions in centimetres are an easy mistake.
  const gaps = blues
    .map((blue) =>
      Math.min(
        ...yellows.map((other) =>
          Math.hypot(blue.x - other.x, blue.y - other.y),
        ),
      ),
    )
    .sort((a, b) => a - b);
  const typical = gaps[Math.floor(gaps.length / 2)] ?? 0;
  if (typical < WIDTHS.least || typical > WIDTHS.most) {
    throw new ConeFileError(
      `The track is about ${typical.toFixed(1)} m wide, and it should be 3 to ${WIDTHS.most} m. Check that the positions are in metres.`,
    );
  }
  return blues
    .flatMap((blue) =>
      yellows.map((yellow) => {
        const [dx, dy] = [yellow.x - blue.x, yellow.y - blue.y];
        return {
          blue,
          yellow,
          width: Math.hypot(dx, dy),
          x: (blue.x + yellow.x) / 2,
          y: (blue.y + yellow.y) / 2,
          // Forwards is where blue is on the left.
          heading: Math.atan2(dx, -dy),
        };
      }),
    )
    .filter(({ width }) => width >= WIDTHS.least && width <= WIDTHS.most);
}

function follow(
  pairs: Pair[],
  start: Pose,
): { route: Pair[]; isLoop: boolean } {
  const route: Pair[] = [];
  let at = start;
  let driven = 0;
  for (;;) {
    let best: Pair | undefined;
    let least = Number.POSITIVE_INFINITY;
    for (const pair of pairs) {
      const [dx, dy] = [pair.x - at.x, pair.y - at.y];
      const distance = Math.hypot(dx, dy);
      if (distance < 0.2 || distance > LONGEST_STEP) continue;
      const course = Math.atan2(dy, dx);
      const turn = angleBetween(course, at.heading);
      const skew = angleBetween(course, pair.heading);
      if (turn > 1.4 || skew > 1.2) continue;
      // The next pair is close, straight ahead, and square to the track.
      const cost = distance + 3 * turn + 3 * skew + 1.5 * pair.width;
      if (cost < least) [best, least] = [pair, cost];
    }
    if (!best) return { route, isLoop: false };
    // Back somewhere it has been. What came before that only led up to the lap.
    const seen = route.indexOf(best);
    if (seen >= 0) return { route: route.slice(seen), isLoop: true };
    driven += Math.hypot(best.x - at.x, best.y - at.y);
    route.push(best);
    at = best;
    const first = route[0] as Pair;
    const home = Math.hypot(first.x - at.x, first.y - at.y);
    if (
      driven > 40 &&
      home < 6 &&
      angleBetween(first.heading, at.heading) < 1
    ) {
      return { route, isLoop: true };
    }
  }
}

/** The middle of the track, which can be asked for by distance along it. */
class Line {
  readonly length: number;
  readonly #route: Pair[];
  readonly #isLoop: boolean;
  /** Distance to each pair. */
  readonly #along: number[] = [0];

  constructor(route: Pair[], isLoop: boolean) {
    this.#isLoop = isLoop;
    this.#route = isLoop ? [...route, route[0] as Pair] : route;
    for (let i = 1; i < this.#route.length; i++) {
      const [a, b] = [this.#route[i - 1] as Pair, this.#route[i] as Pair];
      this.#along.push(
        (this.#along[i - 1] ?? 0) + Math.hypot(b.x - a.x, b.y - a.y),
      );
    }
    this.length = this.#along.at(-1) ?? 0;
  }

  #between(distance: number) {
    const wrapped = this.#isLoop
      ? ((distance % this.length) + this.length) % this.length
      : Math.min(Math.max(distance, 0), this.length);
    const next = Math.max(
      this.#along.findIndex((along) => along >= wrapped),
      1,
    );
    const [a, b] = [this.#route[next - 1] as Pair, this.#route[next] as Pair];
    const [from, to] = [this.#along[next - 1] ?? 0, this.#along[next] ?? 0];
    const share = to > from ? (wrapped - from) / (to - from) : 0;
    const mix = (key: "x" | "y" | "width") =>
      a[key] + (b[key] - a[key]) * share;
    return { x: mix("x"), y: mix("y"), width: mix("width") };
  }

  at(distance: number): Pose & { width: number } {
    // Pairs zigzag a little, so the direction is taken over a few metres.
    const [a, b] = [this.#between(distance - 2), this.#between(distance + 2)];
    return {
      ...this.#between(distance),
      heading: Math.atan2(b.y - a.y, b.x - a.x),
    };
  }

  /** How far along the line comes closest to a point. */
  nearest(point: Point): number {
    let [best, least] = [0, Number.POSITIVE_INFINITY];
    for (let i = 1; i < this.#route.length; i++) {
      const [a, b] = [this.#route[i - 1] as Pair, this.#route[i] as Pair];
      const { distance, share } = nearestOn(a, b, point);
      if (distance >= least) continue;
      const [from, to] = [this.#along[i - 1] ?? 0, this.#along[i] ?? 0];
      [best, least] = [from + (to - from) * share, distance];
    }
    return best;
  }
}

const middleOf = (points: Point[]): Point => ({
  x: points.reduce((sum, { x }) => sum + x, 0) / points.length,
  y: points.reduce((sum, { y }) => sum + y, 0) / points.length,
});

/** The cones along one side, in order, for a line to join up. */
const edge = (route: Pair[], side: "blue" | "yellow") =>
  route
    .map((pair) => pair[side])
    .filter((cone, index, all) => cone !== all[index - 1]);

/** The track to drive. Throws a `ConeFileError` that says what is wrong. */
export function trackFromCones(name: string, text: string): Track {
  const { cones, big, start: given } = readCones(text);
  const pairs = pairUp(cones);
  let { route, isLoop } = follow(pairs, given ?? { x: 0, y: 0, heading: 0 });
  const isPlaced = given !== undefined || route.length > 2;
  // Without a start position, any place on the track will do.
  if (!isPlaced) ({ route, isLoop } = follow(pairs, pairs[0] as Pair));
  if (route.length < 3) {
    throw new ConeFileError(
      "There is no track in front of the car. The car_start line says where it starts, or it starts at 0, 0 pointing along x.",
    );
  }

  const line = new Line(route, isLoop);
  const edges = cones.filter(({ colour }) => colour !== "orange");
  const missed = edges.filter((cone) => {
    const { x, y, width } = line.at(line.nearest(cone));
    return Math.hypot(x - cone.x, y - cone.y) > width;
  });
  if (missed.length > 0.1 * edges.length) {
    throw new ConeFileError(
      `The way through isn't clear: it passes ${edges.length - missed.length} of ${edges.length} cones. A track has to be one lane that doesn't cross itself.`,
    );
  }

  // The big orange cones nearest the car are the start line. Any others on a
  // track with two ends are the finish.
  const from = given ?? (isPlaced ? { x: 0, y: 0 } : undefined);
  const distance = (cone: Point) =>
    from ? Math.hypot(cone.x - from.x, cone.y - from.y) : 0;
  const byDistance = big.toSorted((a, b) => distance(a) - distance(b));
  const [atStart, others] = [byDistance.slice(0, 4), byDistance.slice(4)];
  const first =
    atStart.length >= 2 ? line.nearest(middleOf(atStart)) : isLoop ? 0 : 6;
  const last = isLoop
    ? first + line.length
    : others.length >= 2
      ? line.nearest(middleOf(others))
      : line.length;
  if (last - first < 20) throw new ConeFileError("The track is too short.");

  const count = Math.ceil((last - first) / 10);
  const gates: Gate[] = Array.from({ length: count + 1 }, (_, i) => {
    const place = line.at(first + ((last - first) * i) / count);
    return gateAt(place, place.heading, place.width / 2);
  });
  const across = (along: number): Point[] => {
    const place = line.at(along);
    // Gates stick out by a metre at each end.
    const { left, right } = gateAt(place, place.heading, place.width / 2 - 1);
    return [left, right];
  };
  const closed = <T>(points: T[]) =>
    isLoop ? [...points, points[0] as T] : points;

  const beforeLine = line.at(first - 6);
  const start: Pose = isPlaced
    ? (given ?? { x: 0, y: 0, heading: 0 })
    : isLoop
      ? beforeLine
      : (route[0] as Pair);
  const lanes: Lane[] = closed(route)
    .slice(1)
    .map((pair, index) => {
      const before = route[index] as Pair;
      return {
        line: [before, pair].map(({ x, y }) => ({ x, y })),
        halfWidth: Math.max(before.width, pair.width) / 2,
      };
    });
  lanes.push({
    line: [start, route[0] as Pair].map(({ x, y }) => ({ x, y })),
    halfWidth: (route[0] as Pair).width / 2,
  });
  const markings = [
    closed(edge(route, "blue")),
    closed(edge(route, "yellow")),
    across(first),
    ...(isLoop ? [] : [across(last)]),
  ];

  return moveTo(start, {
    id: "",
    name,
    cones,
    markings,
    lanes,
    gates,
    timed: [[0, gates.length - 1]],
    ...AUTOCROSS_RULES,
    hints: ["The clock starts at the line.", ""],
  });
}
