//! Thin layer that lets the browser drive `outlap-physics`.

use outlap_physics::{Car, DT, Inputs, PEAK_SLIP, SpecError, State};
use wasm_bindgen::prelude::*;

/// Checks a car spec. Returns nothing when it is fine, or a JSON object with
/// `field`, `message` and `range` when it isn't.
#[wasm_bindgen(js_name = checkSpec)]
pub fn check_spec(json: &str) -> Option<String> {
    Car::from_json(json).err().map(to_json)
}

/// Slip at which a tyre grips best, for the controls and the debug panel.
#[wasm_bindgen(js_name = peakSlip)]
pub fn peak_slip() -> f64 {
    PEAK_SLIP
}

/// One car being driven.
#[wasm_bindgen]
pub struct Sim {
    car: Car,
    state: State,
}

#[wasm_bindgen]
impl Sim {
    /// Throws the same JSON that `checkSpec` returns if the spec is no good.
    #[wasm_bindgen(constructor)]
    pub fn new(json: &str) -> Result<Sim, String> {
        let car = Car::from_json(json).map_err(to_json)?;
        Ok(Self { car, state: State::default() })
    }

    /// Moves on by one fixed step of 1/240 s.
    pub fn step(&mut self, throttle: f64, brake: f64, steer: f64, gear: u8) {
        let inputs = Inputs { throttle, brake, steer, gear };
        self.state = self.car.step(&self.state, &inputs, DT);
    }

    /// The whole state as numbers, in the order `State` declares them.
    pub fn state(&self) -> Vec<f64> {
        self.state.to_numbers()
    }
}

fn to_json(error: SpecError) -> String {
    serde_json::to_string(&error).expect("a SpecError is plain text and numbers")
}
