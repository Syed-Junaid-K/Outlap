/** One wheel. Wheels are in the order front left, front right, rear left, rear right. */
export interface WheelState {
  /** Spin, rad/s. */
  speed: number;
  /** Force on the road, N. */
  load: number;
  /** Positive when it spins faster than the road. */
  slipRatio: number;
  /** rad, positive when it pushes the car left. */
  slipAngle: number;
}

/** The state of the car in SI units: x forward from the start, y left. */
export interface CarState {
  x: number;
  y: number;
  heading: number;
  yawRate: number;
  speed: number;
  /** Velocity in the car's own axes, m/s. */
  forward: number;
  left: number;
  /** N m, positive when load moves rearwards and to the right. */
  pitchMoment: number;
  rollMoment: number;
  gear: number;
  acceleration: { forward: number; left: number };
  wheels: WheelState[];
}

/** Names the numbers from `Sim.state()`, in the order of `State::to_numbers`. */
export function readState(numbers: Float64Array): CarState {
  const at = (index: number) => numbers[index] ?? Number.NaN;
  const [heading, vx, vy] = [at(2), at(3), at(4)];
  const [sin, cos] = [Math.sin(heading), Math.cos(heading)];
  return {
    x: at(0),
    y: at(1),
    heading,
    yawRate: at(5),
    speed: Math.hypot(vx, vy),
    forward: cos * vx + sin * vy,
    left: cos * vy - sin * vx,
    pitchMoment: at(10),
    rollMoment: at(11),
    gear: at(12),
    // 13 is the time left in a gear change.
    acceleration: { forward: at(14), left: at(15) },
    wheels: [0, 1, 2, 3].map((wheel) => ({
      speed: at(6 + wheel),
      load: at(16 + 3 * wheel),
      slipRatio: at(17 + 3 * wheel),
      slipAngle: at(18 + 3 * wheel),
    })),
  };
}
