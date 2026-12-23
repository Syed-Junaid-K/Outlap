// One run at an event: the clock, the cones and leaving the track.
//
// This only watches the car. Cones are too light to slow it down, so nothing
// here goes back into the physics.
import type { CarState } from "./car-state.ts";
import { STEPS_PER_SECOND } from "./fixed-steps.ts";
import type { CarSpec } from "./spec.ts";
import {
  type Cone,
  type Gate,
  isOnTrack,
  type Point,
  type Track,
} from "./track.ts";

/** How far the nose sticks out in front of the front axle, m. */
export const NOSE = 0.725;
/** Half the width of a cone's base, m. */
const CONE_SIZE = 0.115;

/** The car seen from above, in its own axes. */
export interface CarBox {
  /** Distance from the centre of gravity to each end, and to each side, m. */
  front: number;
  back: number;
  side: number;
  /** Where the tyres touch the road. */
  wheels: Point[];
}

/** One plain box stands in for the whole car, whatever it looks like. */
export function boxOf({ chassis, tyres }: CarSpec): CarBox {
  const { wheelbase, front_weight, track_front, track_rear } = chassis;
  const front = wheelbase * (1 - front_weight);
  const rear = front - wheelbase;
  return {
    front: front + NOSE,
    back: tyres.radius - rear,
    side: (Math.max(track_front, track_rear) + tyres.width) / 2,
    wheels: [
      { x: front, y: track_front / 2 },
      { x: front, y: -track_front / 2 },
      { x: rear, y: track_rear / 2 },
      { x: rear, y: -track_rear / 2 },
    ],
  };
}

/** Where a point on the car is on the track. */
function onTrackAt(car: CarState, { x, y }: Point): Point {
  const [sin, cos] = [Math.sin(car.heading), Math.cos(car.heading)];
  return { x: car.x + x * cos - y * sin, y: car.y + x * sin + y * cos };
}

/**
 * How far through this move, and how far from the left end of the gate, the
 * gate was crossed. Both are 0 to 1. Undefined if it wasn't, or was backwards.
 */
export function crossing(
  { left, right }: Gate,
  from: Point,
  to: Point,
): { when: number; across: number } | undefined {
  const [gx, gy] = [right.x - left.x, right.y - left.y];
  // Negative behind the gate, positive past it.
  const past = ({ x, y }: Point) => gx * (y - left.y) - gy * (x - left.x);
  const [before, after] = [past(from), past(to)];
  if (before >= 0 || after < 0) return undefined;
  const when = before / (before - after);
  const x = from.x + (to.x - from.x) * when;
  const y = from.y + (to.y - from.y) * when;
  const across = ((x - left.x) * gx + (y - left.y) * gy) / (gx * gx + gy * gy);
  return across >= 0 && across <= 1 ? { when, across } : undefined;
}

export class Run {
  readonly track: Track;
  /** Which cones have been hit, by their place in `track.cones`. */
  readonly hit = new Set<number>();
  /** Times all four wheels were off the track, or a slalom was missed. */
  offCourse = 0;
  /** True after going on without crossing the gates in between. */
  isLost = false;
  readonly #box: CarBox;
  /** Steps since the start of the run. */
  #steps = 0;
  /** The gate the car is on its way to. */
  #next = 0;
  /** When each gate was crossed, s. */
  readonly #crossed: number[] = [];
  #isOut = false;
  readonly #missedSlaloms = new Set<number>();
  /** Side the last slalom cone was passed on. */
  #weave: { gate: number; wasLeft: boolean } | undefined;

  constructor(track: Track, box: CarBox) {
    this.track = track;
    this.#box = box;
  }

  get hasStarted(): boolean {
    return this.#next > 0;
  }

  get hasFinished(): boolean {
    return this.#next === this.track.gates.length;
  }

  /** False once the car has left a track where that ends the run. */
  get counts(): boolean {
    return this.track.offCoursePenalty !== null || this.offCourse === 0;
  }

  /** What the driver should do now. */
  get hint(): string {
    const { hints } = this.track;
    return hints[Math.min(this.#next, hints.length - 1)] ?? "";
  }

  /** Seconds on the clock now: this timed stretch, or the last one. */
  get clock(): number {
    let shown = 0;
    for (const [from, to] of this.track.timed) {
      const [start, end] = [this.#crossed[from], this.#crossed[to]];
      if (start === undefined) break;
      shown = (end ?? this.#steps / STEPS_PER_SECOND) - start;
    }
    return shown;
  }

  /** Average of the timed stretches, before penalties, once finished. */
  get driven(): number | undefined {
    if (!this.hasFinished) return undefined;
    const times = this.track.timed.map(
      ([from, to]) =>
        (this.#crossed[to] ?? Number.NaN) - (this.#crossed[from] ?? Number.NaN),
    );
    return times.reduce((sum, time) => sum + time, 0) / times.length;
  }

  get penalty(): number {
    const { conePenalty, offCoursePenalty } = this.track;
    return (
      this.hit.size * conePenalty + this.offCourse * (offCoursePenalty ?? 0)
    );
  }

  /** The time that counts, or undefined if there isn't one. */
  get result(): number | undefined {
    const { driven } = this;
    return driven === undefined || !this.counts
      ? undefined
      : driven + this.penalty;
  }

  /** Watches one physics step. Returns the cones hit in it. */
  step(before: CarState, now: CarState): number[] {
    const nose = { x: this.#box.front, y: 0 };
    this.#passGates(onTrackAt(before, nose), onTrackAt(now, nose));
    this.#steps += 1;
    if (this.hasStarted && !this.hasFinished) this.#checkEdges(now);
    return this.#hitCones(now);
  }

  #passGates(from: Point, to: Point) {
    const { gates, maySkip } = this.track;
    // The start can't be skipped.
    const furthest = this.hasStarted ? this.#next + maySkip : 0;
    for (let index = this.#next; index < gates.length; index++) {
      const gate = gates[index] as Gate;
      const crossed = crossing(gate, from, to);
      if (!crossed) continue;
      if (index > furthest) {
        this.isLost = this.hasStarted;
        return;
      }
      for (const { slalom } of gates.slice(this.#next, index)) {
        if (slalom !== undefined) this.#missSlalom(slalom);
      }
      if (gate.slalom !== undefined) {
        const wasLeft = crossed.across < 0.5;
        const last = this.#weave;
        // Passing two cones in a row on the same side isn't weaving.
        if (
          last?.gate === index - 1 &&
          gates[last.gate]?.slalom === gate.slalom &&
          last.wasLeft === wasLeft
        ) {
          this.#missSlalom(gate.slalom);
        }
        this.#weave = { gate: index, wasLeft };
      }
      this.#crossed[index] = (this.#steps + crossed.when) / STEPS_PER_SECOND;
      this.#next = index + 1;
      this.isLost = false;
      return;
    }
  }

  /** Missing several gates of one slalom counts once. */
  #missSlalom(slalom: number) {
    if (this.#missedSlaloms.has(slalom)) return;
    this.#missedSlaloms.add(slalom);
    this.offCourse += 1;
  }

  #checkEdges(car: CarState) {
    const isOut = !this.#box.wheels.some((wheel) =>
      isOnTrack(this.track, onTrackAt(car, wheel)),
    );
    if (isOut && !this.#isOut) this.offCourse += 1;
    this.#isOut = isOut;
  }

  /**
   * A cone counts as soon as it is touched. The rules let one that only shuffles
   * inside its painted box go free, but at speed they never stop that short.
   */
  #hitCones(car: CarState): number[] {
    const { front, back, side } = this.#box;
    const [sin, cos] = [Math.sin(car.heading), Math.cos(car.heading)];
    const hit: number[] = [];
    this.track.cones.forEach((cone: Cone, index) => {
      if (this.hit.has(index)) return;
      const [dx, dy] = [cone.x - car.x, cone.y - car.y];
      const [ahead, left] = [dx * cos + dy * sin, dy * cos - dx * sin];
      if (
        ahead < front + CONE_SIZE &&
        ahead > -back - CONE_SIZE &&
        Math.abs(left) < side + CONE_SIZE
      ) {
        this.hit.add(index);
        hit.push(index);
      }
    });
    return hit;
  }
}
