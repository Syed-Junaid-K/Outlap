import cv from "../../cars/reference-cv.json" with { type: "json" };
import ev from "../../cars/reference-ev.json" with { type: "json" };
import { BestTimes } from "./best-times.ts";
import { Game } from "./game.ts";
import { make } from "./make.ts";
import { Panel } from "./panel.ts";
import { RunPanel } from "./run-panel.ts";
import type { Store } from "./saved-list.ts";
import { TrackScene } from "./scene.ts";
import { mountSettings } from "./settings.ts";
import { Setups } from "./setups.ts";
import type { CarSpec, SpecError } from "./spec.ts";
import { TRACKS } from "./tracks.ts";
import init, { checkSpec, peakSlip } from "./wasm/outlap_wasm.js";
import { loadWheel, saveWheel } from "./wheel.ts";
import { mountWheelSetup } from "./wheel-setup.ts";

function find<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`index.html has no #${id}`);
  return element as T;
}

const loading = find("loading");

try {
  const scene = new TrackScene(find<HTMLCanvasElement>("view"));
  await init();

  const defaults = { ev: ev as CarSpec, cv: cv as CarSpec };
  const check = (spec: unknown): SpecError | undefined => {
    const error = checkSpec(JSON.stringify(spec));
    return error === undefined ? undefined : JSON.parse(error);
  };
  // Reading `localStorage` itself can throw when the browser blocks it.
  const store: Store = {
    getItem: (key) => localStorage.getItem(key),
    setItem: (key, value) => localStorage.setItem(key, value),
  };
  const setups = new Setups(
    store,
    defaults.ev,
    (spec) => check(spec) === undefined,
  );

  const dialog = find<HTMLDialogElement>("settings");
  const settings = mountSettings(dialog, { setups, defaults, check });

  const wheelDialog = find<HTMLDialogElement>("wheel");

  let driven = setups.current;
  const game = new Game(
    driven,
    TRACKS[0],
    scene,
    new Panel(find("telemetry"), peakSlip()),
    new RunPanel(find("run"), new BestTimes(store)),
    () => dialog.open || wheelDialog.open,
  );

  // Buttons rather than a menu, because a menu would take the arrow keys.
  const trackButtons = TRACKS.map((track, index) => {
    const button = make("button", { type: "button", textContent: track.name });
    button.ariaPressed = String(index === 0);
    button.addEventListener("click", () => {
      for (const other of trackButtons) {
        other.ariaPressed = String(other === button);
      }
      game.setTrack(track);
    });
    return button;
  });
  find("tracks").append(...trackButtons);

  const wheel = loadWheel(store);
  game.setWheel(wheel);
  const wheelSetup = mountWheelSetup(wheelDialog, wheel, (setup) => {
    game.setWheel(setup);
    return saveWheel(store, setup);
  });
  find("open-wheel").addEventListener("click", () => {
    game.letGo();
    wheelSetup.open();
  });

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
  find("run").hidden = false;
} catch (error) {
  loading.textContent =
    "Outlap could not start. It needs WebGL and WebAssembly, so try a newer browser, or turn on hardware acceleration in this one.";
  throw error;
}
