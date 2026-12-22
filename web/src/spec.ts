/**
 * A car spec as JSON, in SI units. `crates/physics/src/spec.rs` describes the
 * fields and checks them, so this only names what the page itself touches.
 */
export interface CarSpec {
  name: string;
  chassis: {
    mass: number;
    wheelbase: number;
    track_front: number;
    track_rear: number;
    cg_height: number;
    front_weight: number;
  };
  tyres: { radius: number; width: number };
  steering: { max_angle: number };
  powertrain: { type: "ev" | "cv"; gear_ratios?: number[] };
}

/** Why the physics refused a spec. */
export interface SpecError {
  /** Such as "chassis.mass". */
  field: string;
  message: string;
  /** Lowest and highest value allowed, in SI units. */
  range: [number, number] | null;
}
