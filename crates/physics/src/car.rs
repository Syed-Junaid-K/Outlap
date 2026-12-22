use crate::spec::{CarSpec, SpecError};

/// A car whose spec has been checked.
#[derive(Clone, Debug)]
pub struct Car {
    yaw_inertia: f64,
}

impl Car {
    pub fn new(spec: CarSpec) -> Result<Self, SpecError> {
        spec.check()?;
        Ok(Self { yaw_inertia: spec.chassis.yaw_inertia_or_estimate() })
    }

    pub fn from_json(json: &str) -> Result<Self, SpecError> {
        Self::new(CarSpec::from_json(json)?)
    }

    pub fn yaw_inertia(&self) -> f64 {
        self.yaw_inertia
    }
}
