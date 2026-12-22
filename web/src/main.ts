import cv from "../../cars/reference-cv.json" with { type: "json" };
import ev from "../../cars/reference-ev.json" with { type: "json" };
import { Game } from "./game.ts";
import { Panel } from "./panel.ts";
import { SkidpadScene } from "./scene.ts";
import { mountSettings } from "./settings.ts";
import { Setups } from "./setups.ts";
import type { CarSpec, SpecError } from "./spec.ts";
import init, { checkSpec, peakSlip } from "./wasm/outlap_wasm.js";

function find<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`index.html has no #${id}`);
  return element as T;
}

const loading = find("loading");

try {
  const scene = new SkidpadScene(find<HTMLCanvasElement>("view"));
  await init();

  const defaults = { ev: ev as CarSpec, cv: cv as CarSpec };
  const check = (spec: unknown): SpecError | undefined => {
    const error = checkSpec(JSON.stringify(spec));
    return error === undefined ? undefined : JSON.parse(error);
  };
  const setups = new Setups(
    // Reading `localStorage` itself can throw when the browser blocks it.
    {
      getItem: (key) => localStorage.getItem(key),
      setItem: (key, value) => localStorage.setItem(key, value),
    },
    defaults.ev,
    (spec) => check(spec) === undefined,
  );

  const dialog = find<HTMLDialogElement>("settings");
  const settings = mountSettings(dialog, { setups, defaults, check });

  let driven = setups.current;
  const game = new Game(
    driven,
    scene,
    new Panel(find("telemetry"), peakSlip()),
    () => dialog.open,
  );

  find("open-settings").addEventListener("click", () => {
    game.letGo();
    dialog.showModal();
  });
  find("leave-settings").addEventListener("submit", (event) => {
    if (!settings.isReady()) event.preventDefault();
  });
  dialog.addEventListener("close", () => {
    settings.discard();
    // Carry on from the same place unless the car itself has changed.
    const nameless = (spec: CarSpec) => JSON.stringify({ ...spec, name: "" });
    if (nameless(setups.current) !== nameless(driven)) {
      driven = setups.current;
      game.setCar(driven);
    }
  });
  find("reset-car").addEventListener("click", () => game.reset());

  // On a small window the panel would cover the car.
  if (innerWidth < 700) {
    for (const part of document.querySelectorAll("details")) part.open = false;
  }
  loading.remove();
  find("driving").hidden = false;
} catch (error) {
  loading.textContent =
    "Outlap could not start. It needs WebGL and WebAssembly, so try a newer browser, or turn on hardware acceleration in this one.";
  throw error;
}
