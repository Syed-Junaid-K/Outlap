//! Vehicle physics for Outlap.
//!
//! ```text
//! let car = Car::from_json(json)?;                  // checks the spec
//! state = car.step(&state, &inputs, DT);            // 240 times a second
//! ```
//!
//! Start reading at `car.rs`, which has the equations of motion. `tyre.rs` has
//! the grip, `powertrain.rs` the drive torque and `spec.rs` the numbers that
//! describe a car.
#![forbid(unsafe_code)]

mod car;
mod powertrain;
mod spec;
mod tyre;

pub use car::{Car, DT, Inputs, State, Wheel};
pub use spec::*;
pub use tyre::PEAK_SLIP;
