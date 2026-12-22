//! A spec can come from a stranger's share link, so everything in it is checked.

use outlap_physics::{Car, CarSpec, SpecError};
use serde_json::{Value, json};

const EV: &str = include_str!("../../../cars/reference-ev.json");
const CV: &str = include_str!("../../../cars/reference-cv.json");

/// The reference EV with one value replaced, for example `"/chassis/mass"`.
fn with(path: &str, value: Value) -> Result<Car, SpecError> {
    let mut spec: Value = serde_json::from_str(EV).unwrap();
    *spec.pointer_mut(path).expect("path is in the spec") = value;
    Car::from_json(&spec.to_string())
}

fn bad_field(result: Result<Car, SpecError>) -> String {
    result.expect_err("the spec should be rejected").field
}

#[test]
fn both_reference_cars_are_valid() {
    Car::from_json(EV).unwrap();
    Car::from_json(CV).unwrap();
}

#[test]
fn values_out_of_range_are_rejected_and_named() {
    for (path, value, field) in [
        ("/version", json!(2), "version"),
        ("/name", json!(" "), "name"),
        ("/chassis/mass", json!(0), "chassis.mass"),
        ("/chassis/mass", json!(-300), "chassis.mass"),
        ("/chassis/front_weight", json!(1.2), "chassis.front_weight"),
        ("/tyres/radius", json!(0), "tyres.radius"),
        ("/tyres/friction", json!(50), "tyres.friction"),
        ("/brakes/front_bias", json!(-0.1), "brakes.front_bias"),
        ("/differential/lock", json!(1.1), "differential.lock"),
        ("/powertrain/gear_ratio", json!(0), "powertrain.gear_ratio"),
        ("/powertrain/torque_curve", json!([]), "powertrain.torque_curve"),
        // Engine speed has to rise from point to point.
        ("/powertrain/torque_curve", json!([[500, 100], [400, 100]]), "powertrain.torque_curve"),
    ] {
        assert_eq!(bad_field(with(path, value.clone())), field, "{path} = {value}");
    }
}

#[test]
fn a_range_error_says_what_the_range_is() {
    let error = with("/brakes/front_bias", json!(2)).unwrap_err();
    assert_eq!(error.range, Some([0.0, 1.0]));
}

#[test]
fn a_misspelt_field_is_an_error_rather_than_ignored() {
    let mut spec: Value = serde_json::from_str(EV).unwrap();
    spec["chassis"]["yaw_intertia"] = json!(120);
    assert!(Car::from_json(&spec.to_string()).is_err());

    let mut spec: Value = serde_json::from_str(EV).unwrap();
    spec["powertrain"]["final_drive"] = json!(3);
    assert!(Car::from_json(&spec.to_string()).is_err());
}

#[test]
fn text_that_is_not_a_spec_is_an_error() {
    assert!(Car::from_json("").is_err());
    assert!(Car::from_json("[]").is_err());
    assert!(with("/chassis/mass", json!(null)).is_err());
}

/// The settings page looks values up by name, so a spec has to be made of named
/// values all the way down. JSON libraries are more forgiving than that.
#[test]
fn lists_in_place_of_named_values_are_an_error() {
    let as_list = |value: &Value| Value::from_iter(value.as_object().unwrap().values().cloned());
    let spec: Value = serde_json::from_str(EV).unwrap();
    assert!(Car::from_json(&as_list(&spec).to_string()).is_err());
    for group in ["chassis", "tyres", "aero", "brakes", "steering", "differential", "powertrain"] {
        let mut spec = spec.clone();
        spec[group] = as_list(&spec[group]);
        assert!(Car::from_json(&spec.to_string()).is_err(), "{group}");
    }
}

#[test]
fn yaw_inertia_may_be_missing_but_not_null() {
    let mut spec: Value = serde_json::from_str(EV).unwrap();
    spec["chassis"]["yaw_inertia"] = Value::Null;
    assert!(Car::from_json(&spec.to_string()).is_err());
}

#[test]
fn yaw_inertia_is_estimated_only_when_missing() {
    let mut spec: CarSpec = serde_json::from_str(EV).unwrap();
    // 0.75 * m * a * b, with the axles 0.8525 m and 0.6975 m from the centre of gravity.
    let estimated = Car::new(spec.clone()).unwrap().yaw_inertia();
    assert!((estimated - 133.8).abs() < 0.1, "{estimated}");

    spec.chassis.yaw_inertia = Some(150.0);
    assert_eq!(Car::new(spec).unwrap().yaw_inertia(), 150.0);
}
