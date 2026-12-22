/**
 * A car spec as JSON, in SI units. `crates/physics/src/spec.rs` describes the
 * fields and checks them, so this only names what the page itself touches.
 */
export interface CarSpec {
  name: string;
  powertrain: { type: "ev" | "cv" };
}

/** Why the physics refused a spec. */
export interface SpecError {
  /** Such as "chassis.mass". */
  field: string;
  message: string;
  /** Lowest and highest value allowed, in SI units. */
  range: [number, number] | null;
}
