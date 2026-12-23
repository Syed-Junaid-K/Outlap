// A car with scripted hands, shared by the tests that drive.
import { readFileSync } from "node:fs";
import { type CarState, readState } from "../src/car-state.ts";
import { type Controls, type Demand, Hands } from "../src/controls.ts";
import { STEPS_PER_SECOND } from "../src/fixed-steps.ts";
import { boxOf } from "../src/run.ts";
import type { CarSpec } from "../src/spec.ts";
import { initSync, peakSlip, Sim } from "../src/wasm/outlap_wasm.js";

const file = (relative: string) =>
  readFileSync(new URL(relative, import.meta.url));

initSync({ module: file("../src/wasm/outlap_wasm_bg.wasm") });
const EV = file("../../cars/reference-ev.json").toString();
export const spec: CarSpec = JSON.parse(EV);
export const box = boxOf(spec);

const NOTHING: Demand = { throttle: 0, brake: 0, steer: 0, keyboard: true };

/** A car and someone at the keyboard. */
export class Drive {
  readonly #sim = new Sim(EV);
  readonly #hands = new Hands(spec, peakSlip());
  state: CarState = readState(this.#sim.state(), box.front);
  controls: Controls = { throttle: 0, brake: 0, steer: 0 };

  step(demand: Partial<Demand>) {
    this.controls = this.#hands.move({ ...NOTHING, ...demand }, this.state);
    const { throttle, brake, steer } = this.controls;
    this.#sim.step(throttle, brake, steer, 1);
    this.state = readState(this.#sim.state(), box.front);
  }

  hold(demand: Partial<Demand>, seconds: number) {
    for (let i = 0; i < seconds * STEPS_PER_SECOND; i++) this.step(demand);
  }

  /** Angle from where the car points to where it goes, in radians. */
  get sideslip(): number {
    return Math.atan2(this.state.left, this.state.forward);
  }
}
