import cv from "../../cars/reference-cv.json" with { type: "json" };
import ev from "../../cars/reference-ev.json" with { type: "json" };
import { mountSettings } from "./settings.ts";
import { Setups } from "./setups.ts";
import type { CarSpec, SpecError } from "./spec.ts";
import init, { checkSpec } from "./wasm/outlap_wasm.js";

const root = document.querySelector("main");
if (!root) throw new Error("index.html has no <main>");

try {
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
  document.querySelector("#loading")?.remove();
  mountSettings(root, { setups, defaults, check });
} catch (error) {
  const loading = document.querySelector("#loading");
  if (loading) {
    loading.textContent =
      "The physics could not load. Reload the page, or try a newer browser.";
  }
  throw error;
}
