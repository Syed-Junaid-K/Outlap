// Runs the physics in fixed steps and draws in between them.
import { type CarState, readState } from "./car-state.ts";
import { Hands } from "./controls.ts";
import { FixedSteps, STEPS_PER_SECOND } from "./fixed-steps.ts";
import { Input } from "./input.ts";
import type { Panel } from "./panel.ts";
import type { Pose, SkidpadScene } from "./scene.ts";
import type { CarSpec } from "./spec.ts";
import { peakSlip, Sim } from "./wasm/outlap_wasm.js";
import type { WheelSetup } from "./wheel.ts";

/**
 * How far the body leans in a 1 g corner or under 1 g of braking, rad. The
 * physics has no springs, so this is only for show. About double a real car.
 */
const LEAN_PER_G = 0.035;

/** The car at one physics step. */
interface Moment {
  state: CarState;
  steer: number;
  /** How far each wheel has turned, rad. */
  spin: number[];
}

export class Game {
  readonly #scene: SkidpadScene;
  readonly #panel: Panel;
  readonly #input: Input;
  readonly #isPaused: () => boolean;
  readonly #steps = new FixedSteps();
  #spec: CarSpec;
  #sim: Sim;
  #hands: Hands;
  #gear = 1;
  #before: Moment;
  #now: Moment;
  #lastFrame = 0;

  constructor(
    spec: CarSpec,
    scene: SkidpadScene,
    panel: Panel,
    isPaused: () => boolean,
  ) {
    this.#scene = scene;
    this.#panel = panel;
    this.#isPaused = isPaused;
    this.#input = new Input(
      {
        reset: () => this.reset(),
        shift: (by) => {
          const gears = this.#spec.powertrain.gear_ratios?.length ?? 1;
          this.#gear = Math.min(Math.max(this.#gear + by, 1), gears);
        },
      },
      isPaused,
    );
    this.#spec = spec;
    this.#sim = new Sim(JSON.stringify(spec));
    this.#hands = new Hands(spec, peakSlip());
    this.#now = this.#before = this.#standing();
    scene.setCar(spec);
    requestAnimationFrame((time) => {
      this.#lastFrame = time;
      this.#frame(time);
    });
  }

  /** Swaps the car, back on the start. */
  setCar(spec: CarSpec) {
    this.#spec = spec;
    this.#scene.setCar(spec);
    this.reset();
  }

  /** Puts the car back on the start, standing still. */
  reset() {
    this.#sim.free();
    this.#sim = new Sim(JSON.stringify(this.#spec));
    this.#hands = new Hands(this.#spec, peakSlip());
    this.#gear = 1;
    this.#now = this.#before = this.#standing();
    this.#scene.snapCamera(0);
  }

  /** Drives with this steering wheel whenever it is plugged in. */
  setWheel(wheel: WheelSetup | undefined) {
    this.#input.wheel = wheel;
  }

  /** Lets go of every key, because the page won't see them being released. */
  letGo() {
    this.#input.letGo();
  }

  #standing(): Moment {
    return {
      state: readState(this.#sim.state()),
      steer: 0,
      spin: [0, 0, 0, 0],
    };
  }

  #frame(time: number) {
    const seconds = Math.max(0, time - this.#lastFrame) / 1000;
    this.#lastFrame = time;
    if (!this.#isPaused()) {
      const demand = this.#input.read();
      const steps = this.#steps.advance(seconds);
      for (let i = 0; i < steps; i++) {
        const { state, spin } = this.#now;
        const { throttle, brake, steer } = this.#hands.move(demand, state);
        this.#sim.step(throttle, brake, steer, this.#gear);
        const next = readState(this.#sim.state());
        this.#before = this.#now;
        this.#now = {
          state: next,
          steer: steer * this.#spec.steering.max_angle,
          spin: spin.map(
            (angle, i) =>
              angle + (next.wheels[i]?.speed ?? 0) / STEPS_PER_SECOND,
          ),
        };
      }
      this.#scene.draw(this.#pose(), seconds);
      this.#panel.show(this.#now.state, seconds);
    }
    requestAnimationFrame((time) => this.#frame(time));
  }

  /** The car between the last two steps, so motion is smooth on any screen. */
  #pose(): Pose {
    const [a, b] = [this.#before, this.#now];
    const mix = (from: number, to: number) =>
      from + (to - from) * this.#steps.fraction;
    const { mass, cg_height } = this.#spec.chassis;
    const lean = LEAN_PER_G / (mass * 9.81 * cg_height);
    return {
      x: mix(a.state.x, b.state.x),
      y: mix(a.state.y, b.state.y),
      heading: mix(a.state.heading, b.state.heading),
      roll: lean * mix(a.state.rollMoment, b.state.rollMoment),
      pitch: lean * mix(a.state.pitchMoment, b.state.pitchMoment),
      steer: mix(a.steer, b.steer),
      spin: b.spin.map((angle, i) => mix(a.spin[i] ?? angle, angle)),
    };
  }
}
