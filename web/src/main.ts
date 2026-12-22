import init from "./wasm/outlap_wasm.js";

await init();
const status = document.querySelector("#status");
if (status) status.textContent = "Physics loaded.";
