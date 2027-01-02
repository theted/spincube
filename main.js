// The standalone page at spincube.sundbergsolutions.se. It owns the whole
// window, so it takes the wheel, Space and every touch, and draws the
// light-line backdrop.

import { mountSpinCube } from "./index.js";
import { BACKDROP } from "./constants.js";
import { createHud } from "./components/hud.js";
import { BACKDROP_PATTERNS } from "./shaders/backdropPatterns/index.js";
import { applyOverrides } from "./utils/settings.js";

const hud = createHud();
let lit = false;

const mount = (options) => {
  try {
    return mountSpinCube(document.body, options);
  } catch (error) {
    document.body.classList.add("failed"); // The page says so (index.html)
    throw error;
  }
};

const cube = mount({
  background: "scene",
  wheelZoom: true,
  keyboard: true,
  touchAction: "none",
  pressAnywhere: true,
  onFrame: (motion, input) => {
    hud(motion, input);
    // The first frame is drawn: bring the scene up over the unlit S
    if (!lit) {
      lit = true;
      document.body.classList.add("lit");
    }
  },
  // A press on the scene leaves focus where it was, so hand the keyboard back
  // from the debug panel's fields, or Space and "d" would stay with them
  onPress: () => {
    if (document.activeElement?.closest(".lil-gui")) document.activeElement.blur();
  },
});

// A look to start with, without the debug panel: ?look=Kagome (any of the
// panel's looks, by name) and/or ?pattern=grid (any BACKDROP.pattern)
const params = new URLSearchParams(window.location.search);
if (params.has("look") || params.has("pattern")) {
  // The looks come with the debug panel's chunk
  import("./components/debugPresets.js").then(({ LOOKS }) => {
    const look = params.get("look") ?? "";
    if (Object.hasOwn(LOOKS, look)) applyOverrides(structuredClone(LOOKS[look]));
    const pattern = params.get("pattern") ?? "";
    if (Object.hasOwn(BACKDROP_PATTERNS, pattern)) BACKDROP.pattern = pattern;
    cube.applySettings();
  });
}

cube.renderer.domElement.setAttribute("role", "img");
cube.renderer.domElement.setAttribute("aria-label", "A glass solid with a glowing S inside");

// Debug panel: ?debug in the URL, or press "d" during development. Once it's
// open, "d" hides and shows it in any build.
let debugPanel = null; // A promise of the panel, loaded on first use
const toggleDebugPanel = () => {
  if (debugPanel) {
    debugPanel.then((panel) => panel.toggle());
    return;
  }
  debugPanel = import("./components/debugPanel.js").then(({ createDebugPanel }) =>
    createDebugPanel(cube.applySettings)
  );
};
const debugRequested = params.has("debug");
if (debugRequested) toggleDebugPanel();
if (import.meta.env.DEV || debugRequested) {
  window.addEventListener("keydown", (event) => {
    // Not while typing in one of the panel's fields, and not Ctrl or Cmd+D,
    // which is the browser's bookmark
    if (event.key !== "d" || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!event.target.closest?.("input, select, textarea")) toggleDebugPanel();
  });
}
if (import.meta.env.DEV) {
  // Hook for automated screenshots and poking at the state from the console
  window.spincube = cube;
}
