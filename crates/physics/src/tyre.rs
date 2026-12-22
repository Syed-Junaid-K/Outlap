//! The tyre: how hard it pushes for a given load and amount of sliding.
//!
//! Three ideas, all standard:
//!
//! 1. Grip is friction times load, and friction falls as load rises.
//! 2. Force grows with slip up to a peak, then drops a little once the tyre is
//!    properly sliding. The curve is a simplified "Magic Formula",
//!    sin(C atan(B x)) (Pacejka, "Tire and Vehicle Dynamics").
//! 3. Slip along the wheel and across it share one curve. The force points
//!    straight against the sliding, so braking uses up cornering grip and the
//!    total can never exceed friction times load. See Velenis, Frazzoli and
//!    Tsiotras, "Steady-state cornering equilibria and stabilisation for a
//!    vehicle during extreme operating conditions" (2010).
//!
//! The numbers are generic ones for a small slick, not measured tyre data.
//! Left out: camber, temperature, wear, self-aligning torque, and the short
//! delay before a rolling tyre builds up side force.

use crate::spec::{REFERENCE_LOAD, Tyres};
use std::f64::consts::PI;

/// Slip at which the tyre pushes hardest: 13% wheelspin, or 7.4 degrees of slip
/// angle. Small slicks are quoted anywhere from 3 to 15 degrees.
pub const PEAK_SLIP: f64 = 0.13;

/// Grip left when sliding a long way past the peak, as a share of the peak.
/// Below 1 so that a slide costs something, but close enough to be caught.
const SLIDING_SHARE: f64 = 0.8;

#[derive(Clone, Debug)]
pub struct Tyre {
    pub radius: f64,
    friction: f64,
    load_sensitivity: f64,
    /// B and C of the Magic Formula, see `Tyre::new`.
    b: f64,
    c: f64,
}

impl Tyre {
    pub fn new(spec: &Tyres) -> Self {
        // For large x, sin(C atan(B x)) tends to sin(C pi / 2). Setting that to
        // the sliding share, on the branch past the peak, gives C.
        let c = 2.0 - 2.0 / PI * libm::asin(SLIDING_SHARE);
        // The peak is where C atan(B x) = pi / 2. Putting it at x = 1 gives B.
        let b = libm::tan(PI / (2.0 * c));
        Self {
            radius: spec.radius,
            friction: spec.friction,
            load_sensitivity: spec.load_sensitivity,
            b,
            c,
        }
    }

    /// Peak force divided by load. Each extra `REFERENCE_LOAD` takes the same
    /// share off, which matches a straight line in the normal range and, unlike
    /// the line, never reaches zero. Total grip, friction times load, still rises
    /// with load up to -`REFERENCE_LOAD` / ln(1 - sensitivity). That is 5900 N at
    /// 12% and 2100 N at the 30% that `CarSpec::check` allows at most.
    pub fn friction(&self, load: f64) -> f64 {
        let extra = (load - REFERENCE_LOAD) / REFERENCE_LOAD;
        self.friction * libm::pow(1.0 - self.load_sensitivity, extra)
    }

    /// Force for each m/s of sliding, N s/m, with the force pointing against
    /// the sliding. `rolling_speed` is what slip is measured against.
    ///
    /// Working with force per sliding speed instead of force means nothing is
    /// divided by zero when the tyre isn't sliding.
    pub fn drag_per_speed(&self, load: f64, sliding_speed: f64, rolling_speed: f64) -> f64 {
        let x = sliding_speed / (rolling_speed * PEAK_SLIP);
        // sin(C atan(B x)) / x, which tends to B C as x goes to zero.
        let curve_over_x =
            if x > 1e-9 { libm::sin(self.c * libm::atan(self.b * x)) / x } else { self.b * self.c };
        self.friction(load) * load * curve_over_x / (rolling_speed * PEAK_SLIP)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tyre() -> Tyre {
        Tyre::new(&Tyres {
            compound: "test".into(),
            radius: 0.23,
            width: 0.19,
            friction: 1.4,
            load_sensitivity: 0.12,
        })
    }

    /// Force at a slip given as a multiple of the peak slip, at 750 N.
    fn force(x: f64) -> f64 {
        let (rolling, sliding) = (10.0, 10.0 * PEAK_SLIP * x);
        tyre().drag_per_speed(750.0, sliding, rolling) * sliding
    }

    #[test]
    fn friction_falls_12_percent_for_each_extra_750_n() {
        assert!((tyre().friction(750.0) - 1.4).abs() < 1e-12);
        assert!((tyre().friction(1500.0) - 1.4 * 0.88).abs() < 1e-12);
        assert!((tyre().friction(2250.0) - 1.4 * 0.88 * 0.88).abs() < 1e-12);
    }

    #[test]
    fn more_load_still_means_more_force_up_to_5_kn() {
        let grip: Vec<f64> = (0..=50)
            .map(|i| f64::from(i) * 100.0)
            .map(|load| tyre().friction(load) * load)
            .collect();
        assert!(grip.is_sorted());
    }

    #[test]
    fn force_peaks_at_the_peak_slip_and_equals_friction_times_load() {
        assert!((force(1.0) - 1.4 * 750.0).abs() < 1e-6);
        for i in 0..2000 {
            assert!(force(f64::from(i) * 0.01) <= 1.4 * 750.0 + 1e-6);
        }
    }

    #[test]
    fn sliding_far_past_the_peak_keeps_80_percent() {
        assert!((force(1e6) / (1.4 * 750.0) - 0.8).abs() < 1e-3);
    }

    #[test]
    fn force_is_zero_without_sliding_and_smooth_next_to_it() {
        assert_eq!(force(0.0), 0.0);
        let (tiny, small) = (force(1e-10) / 1e-10, force(1e-8) / 1e-8);
        assert!((tiny / small - 1.0).abs() < 1e-6);
    }

    /// Published figures for small racing slicks are about 29 per radian.
    #[test]
    fn cornering_stiffness_is_realistic() {
        let per_radian = force(1e-6) / (1e-6 * PEAK_SLIP) / 750.0;
        assert!((26.0..33.0).contains(&per_radian), "{per_radian}");
    }
}
