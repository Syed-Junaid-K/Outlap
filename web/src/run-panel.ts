// The timer over the view.
import type { Best, BestTimes } from "./best-times.ts";
import { make } from "./make.ts";
import type { Run } from "./run.ts";

/** Leaves the page alone if nothing changed, so it isn't read out again. */
function write(element: HTMLElement, text: string) {
  if (element.textContent !== text) element.textContent = text;
}

const seconds = (time: number) => `${time.toFixed(3)} s`;

export class RunPanel {
  readonly #best: BestTimes;
  readonly #time = make("strong");
  readonly #message = make("p", { role: "status" });
  readonly #values = {
    Cones: make("dd"),
    "Off course": make("dd"),
    Best: make("dd"),
  };
  #run: Run | undefined;
  #car = "";
  /** The time to beat, from before this run. */
  #toBeat: Best | undefined;
  #result: number | undefined;

  constructor(root: HTMLElement, best: BestTimes) {
    this.#best = best;
    root.append(
      make("p", { className: "time" }, this.#time, " s"),
      this.#message,
      make(
        "dl",
        {},
        ...Object.entries(this.#values).flatMap(([name, value]) => [
          make("dt", { textContent: name }),
          value,
        ]),
      ),
    );
  }

  /** Follows a new run in the car with this name. */
  start(run: Run, car: string) {
    this.#run = run;
    this.#car = car;
    this.#toBeat = this.#best.get(run.track.id);
    this.#result = undefined;
  }

  /** Call every frame. */
  show() {
    const run = this.#run;
    if (!run) return;
    // Cones hit while slowing down still count, so this can change afterwards.
    if (run.result !== this.#result) this.#keepBest(run);

    const time = run.result ?? run.driven ?? run.clock;
    write(this.#time, time.toFixed(run.hasFinished ? 3 : 2));
    write(this.#message, this.#say(run));
    const { conePenalty, offCoursePenalty } = run.track;
    const count = (times: number, penalty: number | null) =>
      times && penalty
        ? `${times} (+${Number((times * penalty).toFixed(1))} s)`
        : String(times);
    write(this.#values.Cones, count(run.hit.size, conePenalty));
    write(this.#values["Off course"], count(run.offCourse, offCoursePenalty));
    const best = this.#best.get(run.track.id);
    write(
      this.#values.Best,
      best ? `${seconds(best.seconds)}, ${best.car}` : "None yet",
    );
  }

  #keepBest(run: Run) {
    this.#result = run.result;
    if (run.result === undefined) return;
    const best = this.#stands(run.result);
    this.#best.set(
      run.track.id,
      best ?? { seconds: run.result, car: this.#car },
    );
  }

  /** The time to beat, if this result hasn't beaten it. */
  #stands(result: number): Best | undefined {
    const best = this.#toBeat;
    return best && best.seconds <= result ? best : undefined;
  }

  #say(run: Run): string {
    if (!run.counts) {
      return "Off course, so this run doesn't count. Reset the car to go again.";
    }
    if (run.driven !== undefined && run.result !== undefined) {
      const drive =
        run.penalty > 0
          ? `You drove ${seconds(run.driven)}, before penalties.`
          : "A clean run.";
      return `${drive} ${this.#stands(run.result) ? "" : "Your best yet. "}Reset the car to go again.`;
    }
    if (run.isLost) {
      return "You missed part of the track. Go back to it, or reset the car.";
    }
    return run.hint;
  }
}
