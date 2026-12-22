import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FIELDS, readPath, withPath } from "../src/fields.ts";
import { Setups, type Store } from "../src/setups.ts";
import type { CarSpec } from "../src/spec.ts";
import { checkSpec, initSync } from "../src/wasm/outlap_wasm.js";

const file = (relative: string) =>
  readFileSync(new URL(relative, import.meta.url));

initSync({ module: file("../src/wasm/outlap_wasm_bg.wasm") });

const load = (name: string): CarSpec =>
  JSON.parse(file(`../../cars/${name}.json`).toString());
const ev = load("reference-ev");
const cv = load("reference-cv");

const isValid = (spec: unknown) => checkSpec(JSON.stringify(spec)) == null;

function field(path: string) {
  const found = FIELDS.find((field) => field.path === path);
  assert.ok(found, `no field for ${path}`);
  return found;
}

/** Paths of every value in a spec: "chassis.mass", "powertrain.type" and so on. */
function paths(value: object, prefix = ""): string[] {
  return Object.entries(value).flatMap(([key, inner]) =>
    typeof inner === "object" && !Array.isArray(inner)
      ? paths(inner, `${prefix}${key}.`)
      : [prefix + key],
  );
}

function memoryStore(): Store & { text: string | null } {
  return {
    text: null,
    getItem() {
      return this.text;
    },
    setItem(_key, value) {
      this.text = value;
    },
  };
}

test("the page loads the settings", () => {
  // Without this line everything still builds, into a page that does nothing.
  assert.match(file("../index.html").toString(), /src="\/src\/main\.ts"/);
});

test("every value in both reference cars can be adjusted", () => {
  const adjustable = new Set(FIELDS.map((field) => field.path));
  const missing = [...paths(ev), ...paths(cv)].filter(
    (path) => !adjustable.has(path) && path !== "version",
  );
  assert.deepEqual(missing, []);
  assert.ok(
    adjustable.has("chassis.yaw_inertia"),
    "optional, so not in either",
  );
});

test("showing a value and reading it back gives a car that is still valid", () => {
  for (const car of [ev, cv]) {
    let copy = car;
    for (const { path, format, parse } of FIELDS) {
      const value = readPath(car, path);
      if (value !== undefined)
        copy = withPath(copy, path, parse(format(value)));
    }
    assert.equal(checkSpec(JSON.stringify(copy)), undefined);
  }
});

test("values are shown in familiar units and stored in SI", () => {
  assert.equal(field("chassis.front_weight").format(0.45), "45");
  assert.equal(field("chassis.front_weight").parse("45"), 0.45);
  assert.equal(field("powertrain.power_limit").format(80000), "80");
  assert.equal(field("steering.max_angle").format(0.5), "28.65");
  const radians = field("steering.max_angle").parse("30") as number;
  assert.ok(Math.abs(radians - Math.PI / 6) < 1e-12);
});

test("torque curves are typed as lines of rpm and torque", () => {
  const curve = field("powertrain.torque_curve");
  assert.equal(curve.format([[0, 220]]), "0  220");
  const points = curve.parse("0 220\n\n 6000,\t180 \n") as number[][];
  assert.equal(points.length, 2);
  assert.deepEqual(points[0], [0, 220]);
  assert.ok(Math.abs((points[1]?.[0] ?? 0) - 628.3185) < 1e-3);
  assert.throws(() => curve.parse("0 220\n6000"), /Line 2/);
  assert.throws(() => curve.parse("0 lots"), /Line 1/);
});

test("gear ratios are a list, and blanks are refused where a value is needed", () => {
  assert.deepEqual(
    field("powertrain.gear_ratios").parse("2.75, 2 1.5"),
    [2.75, 2, 1.5],
  );
  assert.throws(() => field("powertrain.gear_ratios").parse("2.75, x"));
  assert.throws(() => field("chassis.mass").parse(""));
  assert.equal(field("chassis.yaw_inertia").parse(""), undefined);
});

test("changing a value leaves the original spec alone", () => {
  const heavier = withPath(ev, "chassis.mass", 330);
  assert.equal(readPath(heavier, "chassis.mass"), 330);
  assert.equal(readPath(ev, "chassis.mass"), 300);
  const removed = withPath(ev, "chassis.yaw_inertia", undefined);
  assert.equal(JSON.stringify(removed), JSON.stringify(ev));
});

test("setups are still there after a reload", () => {
  const store = memoryStore();
  const mine = withPath(withPath(ev, "name", "Mine"), "chassis.mass", 280);

  const first = new Setups(store, ev, isValid);
  assert.deepEqual(first.current, ev, "starts as the recommended car");
  assert.ok(first.save(mine));
  assert.ok(first.setCurrent(cv));

  const second = new Setups(store, ev, isValid);
  assert.deepEqual(second.saved, [mine]);
  assert.deepEqual(second.current, cv);
});

test("saving a name again replaces it, and removing takes only that one", () => {
  const setups = new Setups(memoryStore(), ev, isValid);
  const named = (name: string, mass: number) =>
    withPath(withPath(ev, "name", name), "chassis.mass", mass);
  setups.save(named("A", 250));
  setups.save(named("B", 260));
  setups.save(named("A", 270));
  assert.deepEqual(
    setups.saved.map((spec) => [spec.name, readPath(spec, "chassis.mass")]),
    [
      ["A", 270],
      ["B", 260],
    ],
  );
  setups.remove("A");
  assert.deepEqual(
    setups.saved.map((spec) => spec.name),
    ["B"],
  );
});

test("undo puts back exactly what was there", () => {
  const setups = new Setups(memoryStore(), ev, isValid);
  setups.save(withPath(ev, "name", "A"));
  const before = setups.snapshot();
  setups.remove("A");
  setups.setCurrent(cv);
  setups.restore(before);
  assert.deepEqual(
    setups.saved.map((spec) => spec.name),
    ["A"],
  );
  assert.deepEqual(setups.snapshot(), before);
});

test("a setup that cannot be read is skipped but never thrown away", () => {
  const store = memoryStore();
  const good = withPath(ev, "name", "Good");
  const fromTheFuture = { version: 2, name: "Newer" };
  store.text = JSON.stringify({
    current: { nonsense: true },
    saved: [fromTheFuture, good],
  });

  const setups = new Setups(store, ev, isValid);
  assert.deepEqual(setups.current, ev);
  assert.deepEqual(setups.saved, [good]);
  assert.equal(setups.unreadable.length, 1);

  setups.save(withPath(ev, "name", "Another"));
  assert.match(store.text ?? "", /Newer/);
});

test("broken or blocked storage does not stop the page from working", () => {
  const broken = memoryStore();
  broken.text = "{not json";
  assert.deepEqual(new Setups(broken, ev, isValid).current, ev);

  const blocked: Store = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
  };
  const setups = new Setups(blocked, ev, isValid);
  assert.equal(setups.save(cv), false, "says that it was not saved");
  assert.deepEqual(setups.saved, [cv], "but keeps it until the page closes");
});
