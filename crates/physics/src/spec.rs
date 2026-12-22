//! `CarSpec`: everything about a car that changes how it drives.
//!
//! A spec arrives as JSON and may come from a stranger's share link, so
//! `CarSpec::check` has to pass before the physics uses any of it.
//! All values are SI: kg, m, N, W, rad.

use serde::{Deserialize, Deserializer, Serialize};

/// Tyre load at which `Tyres::friction` is quoted, N. Roughly what each tyre
/// of a 300 kg car carries when standing still.
pub const REFERENCE_LOAD: f64 = 750.0;

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CarSpec {
    /// Format version, so that old share links can still be read.
    pub version: u32,
    pub name: String,
    pub class: Class,
    pub chassis: Chassis,
    pub tyres: Tyres,
    pub aero: Aero,
    pub brakes: Brakes,
    pub steering: Steering,
    pub differential: Differential,
    pub powertrain: Powertrain,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Class {
    Formula,
    Kart,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Chassis {
    /// Total mass including the driver, kg.
    pub mass: f64,
    /// Front axle to rear axle, m.
    pub wheelbase: f64,
    /// Distance between the two front wheel centres, m.
    pub track_front: f64,
    /// Distance between the two rear wheel centres, m.
    pub track_rear: f64,
    /// Height of the centre of gravity above the ground, m.
    pub cg_height: f64,
    /// Share of the weight on the front axle at rest, 0 to 1.
    pub front_weight: f64,
    /// Resistance to spinning about the vertical axis, kg m^2.
    /// Estimated when missing, see `Chassis::yaw_inertia_or_estimate`.
    #[serde(default, deserialize_with = "number_not_null")]
    pub yaw_inertia: Option<f64>,
    /// Share of the cornering load transfer that the front axle takes, 0 to 1.
    /// More at the front makes the car push wide, less makes the rear slide.
    pub front_roll_stiffness: f64,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Tyres {
    /// A label for now. The physics uses the numbers below.
    pub compound: String,
    /// Rolling radius, m.
    pub radius: f64,
    /// Tread width, m. Only for drawing the wheels for now.
    pub width: f64,
    /// Peak grip divided by load, at `REFERENCE_LOAD`.
    pub friction: f64,
    /// Share of the friction lost for each extra `REFERENCE_LOAD` on the tyre.
    pub load_sensitivity: f64,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Aero {
    /// Drag coefficient times frontal area, m^2.
    pub drag_area: f64,
    /// Downforce coefficient times area, m^2.
    pub downforce_area: f64,
    /// Share of the downforce on the front axle, 0 to 1.
    pub front_downforce: f64,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Brakes {
    /// Brake force of all four wheels together at full pedal, N.
    pub max_force: f64,
    /// Share of the brake force at the front, 0 to 1.
    pub front_bias: f64,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Steering {
    /// Angle of the front wheels at full lock, rad.
    pub max_angle: f64,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Differential {
    /// Share of the drive torque that can move from the faster rear wheel to
    /// the slower one, 0 to 1. Zero is an open differential. Makers quote the
    /// difference between the wheels instead, so their "40% lock" is 0.2 here.
    pub lock: f64,
}

/// Torque curves are points of (rad/s, N m) in order of rising speed. Torque is
/// a straight line between points, and the last point is the rev limit.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(tag = "type", rename_all = "lowercase", deny_unknown_fields)]
pub enum Powertrain {
    /// Combustion engine with a gearbox.
    Cv {
        torque_curve: Vec<[f64; 2]>,
        /// One ratio per gear, first gear first.
        gear_ratios: Vec<f64>,
        /// Everything after the gearbox, with the primary drive included.
        final_drive: f64,
        /// Share of the engine power that reaches the wheels, 0 to 1.
        efficiency: f64,
    },
    /// Electric motor with one fixed gear.
    Ev {
        torque_curve: Vec<[f64; 2]>,
        /// Most power the battery may give, W.
        power_limit: f64,
        /// Motor turns for each wheel turn.
        gear_ratio: f64,
        /// Share of the battery power that reaches the wheels, 0 to 1.
        efficiency: f64,
    },
}

/// An optional value is left out, not set to null, so that there is only one way
/// to say "estimate it".
fn number_not_null<'de, D: Deserializer<'de>>(from: D) -> Result<Option<f64>, D::Error> {
    f64::deserialize(from).map(Some)
}

/// Why a spec was rejected. Serialised to JSON for the settings page.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct SpecError {
    /// Path of the field, for example `chassis.mass`. Empty when the text could
    /// not be read as a spec at all.
    pub field: String,
    pub message: String,
    /// Lowest and highest value allowed, in SI units, when that is the problem.
    pub range: Option<[f64; 2]>,
}

impl SpecError {
    fn new(field: &str, message: impl Into<String>) -> Self {
        Self { field: field.into(), message: message.into(), range: None }
    }
}

impl std::fmt::Display for SpecError {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        write!(f, "{}: {}", self.field, self.message)
    }
}

impl std::error::Error for SpecError {}

fn in_range(field: &str, value: f64, min: f64, max: f64) -> Result<(), SpecError> {
    // Written so that NaN fails too.
    if value >= min && value <= max {
        return Ok(());
    }
    Err(SpecError {
        field: field.into(),
        message: format!("must be from {min} to {max}"),
        range: Some([min, max]),
    })
}

fn label(field: &str, text: &str) -> Result<(), SpecError> {
    if text.trim().is_empty() || text.chars().count() > 60 {
        return Err(SpecError::new(field, "must be 1 to 60 characters"));
    }
    Ok(())
}

impl Chassis {
    /// Distance from the centre of gravity to the front axle, m.
    pub fn cg_to_front(&self) -> f64 {
        self.wheelbase * (1.0 - self.front_weight)
    }

    /// Distance from the centre of gravity to the rear axle, m.
    pub fn cg_to_rear(&self) -> f64 {
        self.wheelbase * self.front_weight
    }

    /// The usual guess for a road car is m a b, with a and b the distances from
    /// the centre of gravity to each axle. Formula Student cars come out lower,
    /// at 0.66 to 0.83 of that, because the driver and powertrain sit close to
    /// the middle. 0.75 is the centre of that range, not a measurement.
    pub fn yaw_inertia_or_estimate(&self) -> f64 {
        self.yaw_inertia.unwrap_or_else(|| self.estimated_yaw_inertia())
    }

    fn estimated_yaw_inertia(&self) -> f64 {
        0.75 * self.mass * self.cg_to_front() * self.cg_to_rear()
    }
}

impl CarSpec {
    pub fn from_json(json: &str) -> Result<Self, SpecError> {
        let unreadable = |e: serde_json::Error| SpecError::new("", e.to_string());
        let value: serde_json::Value = serde_json::from_str(json).map_err(unreadable)?;
        // serde would also take a plain list of values for any of the structs,
        // but everyone else who reads a spec looks values up by name.
        if !value.as_object().is_some_and(|spec| spec.values().all(|part| !part.is_array())) {
            return Err(SpecError::new("", "a spec is made of named values, not lists"));
        }
        serde_json::from_value(value).map_err(unreadable)
    }

    /// The limits are wide on purpose. They keep out values that make no
    /// physical sense, not cars that would be slow.
    pub fn check(&self) -> Result<(), SpecError> {
        if self.version != 1 {
            return Err(SpecError::new("version", "must be 1"));
        }
        label("name", &self.name)?;

        let c = &self.chassis;
        in_range("chassis.mass", c.mass, 50.0, 2000.0)?;
        in_range("chassis.wheelbase", c.wheelbase, 0.5, 5.0)?;
        in_range("chassis.track_front", c.track_front, 0.4, 3.0)?;
        in_range("chassis.track_rear", c.track_rear, 0.4, 3.0)?;
        in_range("chassis.cg_height", c.cg_height, 0.05, 1.5)?;
        in_range("chassis.front_weight", c.front_weight, 0.1, 0.9)?;
        in_range("chassis.front_roll_stiffness", c.front_roll_stiffness, 0.0, 1.0)?;
        if let Some(yaw_inertia) = c.yaw_inertia {
            // The sensible range depends on the size of the car.
            let estimate = c.estimated_yaw_inertia();
            let (min, max) = ((0.3 * estimate).ceil(), (3.0 * estimate).floor());
            in_range("chassis.yaw_inertia", yaw_inertia, min, max)?;
        }

        let t = &self.tyres;
        label("tyres.compound", &t.compound)?;
        in_range("tyres.radius", t.radius, 0.1, 0.6)?;
        in_range("tyres.width", t.width, 0.03, 0.6)?;
        in_range("tyres.friction", t.friction, 0.1, 3.0)?;
        in_range("tyres.load_sensitivity", t.load_sensitivity, 0.0, 0.3)?;

        in_range("aero.drag_area", self.aero.drag_area, 0.0, 10.0)?;
        in_range("aero.downforce_area", self.aero.downforce_area, 0.0, 20.0)?;
        in_range("aero.front_downforce", self.aero.front_downforce, 0.0, 1.0)?;
        in_range("brakes.max_force", self.brakes.max_force, 0.0, 50_000.0)?;
        in_range("brakes.front_bias", self.brakes.front_bias, 0.0, 1.0)?;
        in_range("steering.max_angle", self.steering.max_angle, 0.05, 1.2)?;
        in_range("differential.lock", self.differential.lock, 0.0, 1.0)?;
        self.powertrain.check()
    }
}

impl Powertrain {
    fn check(&self) -> Result<(), SpecError> {
        let (curve, efficiency) = match self {
            Self::Cv { torque_curve, gear_ratios, final_drive, efficiency } => {
                if gear_ratios.is_empty() || gear_ratios.len() > 10 {
                    return Err(SpecError::new("powertrain.gear_ratios", "needs 1 to 10 gears"));
                }
                for ratio in gear_ratios {
                    in_range("powertrain.gear_ratios", *ratio, 0.2, 30.0)?;
                }
                in_range("powertrain.final_drive", *final_drive, 0.5, 30.0)?;
                (torque_curve, efficiency)
            }
            Self::Ev { torque_curve, power_limit, gear_ratio, efficiency } => {
                in_range("powertrain.power_limit", *power_limit, 100.0, 1_000_000.0)?;
                in_range("powertrain.gear_ratio", *gear_ratio, 0.5, 50.0)?;
                (torque_curve, efficiency)
            }
        };
        in_range("powertrain.efficiency", *efficiency, 0.1, 1.0)?;

        let field = "powertrain.torque_curve";
        if curve.len() < 2 || curve.len() > 64 {
            return Err(SpecError::new(field, "needs 2 to 64 points"));
        }
        for [speed, torque] in curve {
            if !(0.0..=5000.0).contains(speed) || !(0.0..=5000.0).contains(torque) {
                return Err(SpecError::new(field, "has a speed or torque that is out of range"));
            }
        }
        if curve.windows(2).any(|pair| pair[1][0] <= pair[0][0]) {
            return Err(SpecError::new(field, "speeds must rise from point to point"));
        }
        Ok(())
    }
}
