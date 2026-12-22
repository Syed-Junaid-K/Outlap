// What the settings page shows for each value in a car spec. Specs are in SI
// units. This is the one place that converts to the units people use.
import type { CarSpec } from "./spec.ts";

export interface Field {
  /** Where the value sits in the spec, such as "chassis.mass". */
  path: string;
  label: string;
  hint: string;
  unit: string;
  control: "number" | "text" | "lines" | { options: [string, string][] };
  /** How much the arrow keys change a number, in the unit shown. */
  step?: number;
  format(value: unknown): string;
  /** One end of the range the physics allows. For a list, that of each entry. */
  formatLimit(limit: number): string;
  /** Throws an Error with a message for the player if the text makes no sense. */
  parse(text: string): unknown;
}

/** Units that are words get a space: 300 kg, but 45% and 30°. */
export const withUnit = (text: string, { unit }: Field) =>
  /^[a-z]/i.test(unit) ? `${text} ${unit}` : text + unit;

const RPM = 60 / (2 * Math.PI);
const DEGREES = 180 / Math.PI;
const PERCENT = 100;

/** Enough digits to be exact in practice, without showing 45.00000000000001. */
const tidy = (value: number, digits = 4) => String(+value.toFixed(digits));

function toNumber(text: string): number {
  const value = text.trim() === "" ? Number.NaN : Number(text);
  if (!Number.isFinite(value)) throw new Error("Enter a number.");
  return value;
}

/** `scale` is how many of the unit shown make one SI unit. */
function number(
  path: string,
  label: string,
  unit: string,
  step: number,
  hint: string,
  scale = 1,
): Field {
  const format = (value: unknown) =>
    tidy(Number(value) * scale, scale === DEGREES ? 2 : 4);
  return {
    path,
    label,
    hint,
    unit,
    control: "number",
    step,
    format,
    formatLimit: format,
    parse: (text) => toNumber(text) / scale,
  };
}

const share = (path: string, label: string, hint: string) =>
  number(path, label, "%", 1, hint, PERCENT);

function text(path: string, label: string, hint: string): Field {
  return {
    path,
    label,
    hint,
    unit: "",
    control: "text",
    format: String,
    formatLimit: String,
    parse: (text) => text,
  };
}

function choice(
  path: string,
  label: string,
  hint: string,
  options: [string, string][],
): Field {
  return { ...text(path, label, hint), control: { options } };
}

const yawInertia = number(
  "chassis.yaw_inertia",
  "Yaw inertia",
  "kg·m²",
  5,
  "Resistance to spinning. Leave blank to have it estimated.",
);

const torqueCurve: Field = {
  path: "powertrain.torque_curve",
  label: "Torque curve",
  hint: "One point per line: rpm, then N·m. The last line is the rev limit.",
  unit: "",
  control: "lines",
  format: (value) =>
    (value as [number, number][])
      .map(([speed, torque]) => `${tidy(speed * RPM, 0)}  ${tidy(torque)}`)
      .join("\n"),
  formatLimit: String,
  parse: (text) =>
    text.split("\n").flatMap((line, index) => {
      if (line.trim() === "") return [];
      const parts = line.trim().split(/[\s,;]+/);
      const [rpm = Number.NaN, torque = Number.NaN] = parts.map((part) =>
        part === "" ? Number.NaN : Number(part),
      );
      if (parts.length !== 2 || !Number.isFinite(rpm + torque)) {
        throw new Error(`Line ${index + 1} needs an rpm and a torque.`);
      }
      // Hundredths of a rad/s, like the default cars, so that whole rpm come
      // back as exactly the same value.
      return [[Math.round((rpm / RPM) * 100) / 100, torque]];
    }),
};

const gearRatios: Field = {
  path: "powertrain.gear_ratios",
  label: "Gear ratios",
  hint: "First gear first, separated by commas.",
  unit: "",
  control: "text",
  format: (value) => (value as number[]).map((ratio) => tidy(ratio)).join(", "),
  formatLimit: String,
  parse: (text) =>
    text
      .trim()
      .split(/[\s,;]+/)
      .map(toNumber),
};

export const GROUPS: { title: string; fields: Field[] }[] = [
  {
    title: "Car",
    fields: [
      text("name", "Name", "Setups are saved under this name."),
      choice("class", "Class", "Karts get their own handling later.", [
        ["formula", "Formula"],
        ["kart", "Kart"],
      ]),
    ],
  },
  {
    title: "Chassis",
    fields: [
      number("chassis.mass", "Mass", "kg", 5, "Total, with the driver."),
      number(
        "chassis.wheelbase",
        "Wheelbase",
        "m",
        0.01,
        "Front axle to rear axle.",
      ),
      number(
        "chassis.track_front",
        "Front track",
        "m",
        0.01,
        "Between the front wheel centres.",
      ),
      number(
        "chassis.track_rear",
        "Rear track",
        "m",
        0.01,
        "Between the rear wheel centres.",
      ),
      number(
        "chassis.cg_height",
        "Centre of gravity height",
        "m",
        0.01,
        "Lower moves less load around.",
      ),
      share(
        "chassis.front_weight",
        "Weight on the front",
        "Share on the front axle at rest.",
      ),
      share(
        "chassis.front_roll_stiffness",
        "Front roll stiffness",
        "More makes the car push wide, less frees the rear.",
      ),
      {
        ...yawInertia,
        parse: (text) =>
          text.trim() === "" ? undefined : yawInertia.parse(text),
      },
    ],
  },
  {
    title: "Tyres",
    fields: [
      number(
        "tyres.friction",
        "Peak grip",
        "",
        0.05,
        "Grip divided by load, at 750 N per tyre.",
      ),
      share(
        "tyres.load_sensitivity",
        "Load sensitivity",
        "Grip lost for each extra 750 N on a tyre.",
      ),
      number("tyres.radius", "Radius", "m", 0.005, "Rolling radius."),
      number(
        "tyres.width",
        "Width",
        "m",
        0.005,
        "For looks only so far. Does not change the handling.",
      ),
      text(
        "tyres.compound",
        "Compound",
        "A label only so far. Does not change the handling.",
      ),
    ],
  },
  {
    title: "Powertrain",
    fields: [
      choice("powertrain.type", "Type", "Switching swaps in its own values.", [
        ["ev", "Electric"],
        ["cv", "Combustion"],
      ]),
      torqueCurve,
      number(
        "powertrain.power_limit",
        "Battery power limit",
        "kW",
        1,
        "The rules allow 80 kW.",
        1 / 1000,
      ),
      number(
        "powertrain.gear_ratio",
        "Gear ratio",
        "",
        0.1,
        "Motor turns for each wheel turn.",
      ),
      gearRatios,
      number(
        "powertrain.final_drive",
        "Final drive",
        "",
        0.1,
        "After the gearbox, with the primary drive.",
      ),
      share(
        "powertrain.efficiency",
        "Efficiency",
        "Share of the power that reaches the wheels.",
      ),
      share(
        "differential.lock",
        "Differential lock",
        "Drive that can move to the slower rear wheel. 0 is open.",
      ),
    ],
  },
  {
    title: "Aero",
    fields: [
      number(
        "aero.drag_area",
        "Drag area",
        "m²",
        0.1,
        "Drag coefficient times frontal area.",
      ),
      number(
        "aero.downforce_area",
        "Downforce area",
        "m²",
        0.1,
        "Downforce coefficient times area.",
      ),
      share(
        "aero.front_downforce",
        "Downforce on the front",
        "Share on the front axle.",
      ),
    ],
  },
  {
    title: "Brakes and steering",
    fields: [
      number(
        "brakes.max_force",
        "Brake force",
        "N",
        100,
        "All four wheels at full pedal.",
      ),
      share(
        "brakes.front_bias",
        "Brake bias",
        "Share of the braking at the front.",
      ),
      number(
        "steering.max_angle",
        "Steering lock",
        "°",
        1,
        "Front wheel angle at full lock.",
        DEGREES,
      ),
    ],
  },
];

export const FIELDS = GROUPS.flatMap((group) => group.fields);

type Tree = Record<string, unknown>;

export function readPath(spec: CarSpec, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>((node, key) => (node as Tree)[key], spec);
}

/** A copy of the spec with one value changed, or taken out if `undefined`. */
export function withPath(spec: CarSpec, path: string, value: unknown): CarSpec {
  const copy = structuredClone(spec);
  const keys = path.split(".");
  const last = keys.pop() as string;
  const parent = keys.reduce<Tree>(
    (node, key) => node[key] as Tree,
    copy as unknown as Tree,
  );
  if (value === undefined) delete parent[last];
  else parent[last] = value;
  return copy;
}
