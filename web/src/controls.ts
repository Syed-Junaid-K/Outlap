// Turns keys and sticks into what a driver's hands and feet would do.
//
// This runs once per physics step, before the physics. A replay only needs the
// controls that come out of here, so the shaping can change without breaking it.
import type { CarState, WheelState } from "./car-state.ts";
import { STEPS_PER_SECOND } from "./fixed-steps.ts";
import type { CarSpec } from "./spec.ts";

/** What the physics is given. Pedals 0 to 1, steer -1 to 1, positive left. */
export interface Controls {
  throttle: number;
  brake: number;
  steer: number;
}

/** What the player is asking for, in the same ranges. */
export interface Demand extends Controls {
  /** Keys can't be half pressed, so they get help with the pedals. */
  keyboard: boolean;
  /** Set for a steering wheel, where the driver picks the angle themselves. */
  direct?: boolean;
}

/** How fast a driver can turn the front wheels, rad/s. */
const STEER_SPEED = 4;
/**
 * Time for a steering key to take full effect, s, so that a short tap steers
 * a little. Much slower than this and a slide gets away before it is caught.
 */
const KEY_STEER_TIME = 0.1;
/** Time to press a pedal all the way with a key, and to come off it, s. */
const PRESS_TIME = 0.25;
const LIFT_TIME = 0.08;
/** Below this speed full lock is allowed, for turning round, m/s. */
const PARKING_SPEED = 6;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

/** Moves `from` towards `to` by at most `most`. */
const towards = (from: number, to: number, most: number) =>
  from + clamp(to - from, -most, most);

export class Hands {
  #controls: Controls = { throttle: 0, brake: 0, steer: 0 };
  /** The steering asked for, once keys have had time to take effect. */
  #turn = 0;
  readonly #spec: CarSpec;
  readonly #peakSlip: number;

  constructor(spec: CarSpec, peakSlip: number) {
    this.#spec = spec;
    this.#peakSlip = peakSlip;
  }

  /** The controls for the next step. */
  move(demand: Demand, car: CarState): Controls {
    const before = this.#controls;
    this.#turn = demand.keyboard
      ? towards(
          this.#turn,
          demand.steer,
          1 / (KEY_STEER_TIME * STEPS_PER_SECOND),
        )
      : demand.steer;
    const steer = demand.direct
      ? demand.steer
      : this.#steer(this.#turn, car, before.steer);
    if (!demand.keyboard) {
      const { throttle, brake } = demand;
      this.#controls = { throttle, brake, steer };
      return this.#controls;
    }
    const worst = (wheels: WheelState[], size: (wheel: WheelState) => number) =>
      Math.max(...wheels.map(size));
    // Spinning up a tyre that is already sliding sideways is what starts a spin,
    // so the throttle minds both kinds of slip.
    const poweredSlide = worst(car.wheels.slice(2), (wheel) =>
      Math.hypot(wheel.slipRatio, Math.tan(wheel.slipAngle)),
    );
    // Brakes ease off so that a wheel doesn't lock and can still steer. One that
    // is far past its sideways grip can't steer anyway, so there it may lock.
    const locking = worst(car.wheels, (wheel) =>
      Math.abs(Math.tan(wheel.slipAngle)) > 2 * this.#peakSlip
        ? 0
        : Math.abs(wheel.slipRatio),
    );
    const press = (from: number, wanted: number, sliding: number) => {
      const to = wanted * this.#ease(sliding);
      const time = to > from ? PRESS_TIME : LIFT_TIME;
      return towards(from, to, 1 / (time * STEPS_PER_SECOND));
    };
    this.#controls = {
      throttle: press(before.throttle, demand.throttle, poweredSlide),
      brake: press(before.brake, demand.brake, locking),
      steer,
    };
    return this.#controls;
  }

  /**
   * A tyre grips best at one slip angle, so that is what a fully held key asks
   * for: the front wheels that far from the way the front of the car is moving.
   * Turning further would only make it plough on.
   *
   * With no key held the wheels follow the way the car is moving, as they do in
   * a real car when you relax your grip. In a slide that is opposite lock.
   */
  #steer(turn: number, car: CarState, before: number): number {
    const { wheelbase, front_weight } = this.#spec.chassis;
    const toFrontAxle = wheelbase * (1 - front_weight);
    const sideways = car.left + car.yawRate * toFrontAxle;
    // Going backwards there is no sensible direction to follow.
    const travel = car.forward > 1 ? Math.atan2(sideways, car.forward) : 0;
    const slowness = PARKING_SPEED / Math.max(car.speed, 1);
    const angle = travel + turn * this.#peakSlip * Math.max(slowness, 1);

    const lock = this.#spec.steering.max_angle;
    return towards(
      before,
      clamp(angle / lock, -1, 1),
      STEER_SPEED / lock / STEPS_PER_SECOND,
    );
  }

  /** How much of a pedal to keep: all of it up to peak slip, none at twice that. */
  #ease(sliding: number): number {
    return clamp(2 - sliding / this.#peakSlip, 0, 1);
  }
}
