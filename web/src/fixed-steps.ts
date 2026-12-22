/** Must match `DT` in `crates/physics/src/car.rs`. */
export const STEPS_PER_SECOND = 240;

/** After a long pause, such as a hidden tab, skip ahead instead of catching up. */
const LONGEST_FRAME = 0.1;

/** Turns uneven frames into an even number of physics steps. */
export class FixedSteps {
  /** How far between the last step and the next this frame falls, 0 to 1. */
  fraction = 0;

  /** Steps to run for a frame that took this many seconds. */
  advance(seconds: number): number {
    const due =
      this.fraction + Math.min(seconds, LONGEST_FRAME) * STEPS_PER_SECOND;
    const steps = Math.floor(due);
    this.fraction = due - steps;
    return steps;
  }
}
