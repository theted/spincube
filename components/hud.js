import { CAMERA, SPIN } from "../constants.js";

const clamp01 = (v) => Math.max(0, Math.min(1, v));

// Writes to the page only when something changed, so a resting scene leaves
// the DOM alone
const control = (name) => {
  const element = document.querySelector(`[data-control="${name}"]`);
  const fill = element.querySelector("i");
  let shown = null;
  return (amount, on, transform) => {
    const next = transform(Math.round(amount * 200) / 200);
    if (next !== shown) fill.style.transform = shown = next;
    element.toggleAttribute("data-on", on);
  };
};

const grow = (amount) => `scaleX(${amount})`;
const slide = (amount) => `translateX(${amount * 100}%)`;

/**
 * The standalone page's three controls (index.html), each with a light that
 * follows what it does: how hard the solid is spinning, how far it's charged
 * and how close it is.
 * @returns {Function} Call with the motion state and the input state each frame
 */
export const createHud = () => {
  const spin = control("spin");
  const charge = control("charge");
  const zoom = control("zoom");
  const chargeItem = document.querySelector('[data-control="charge"]');

  return (motion, { isDragging }) => {
    // Speed over and above the idle tumble, as a share of the hardest throw
    const idle = Math.hypot(SPIN.idle.x, SPIN.idle.y, SPIN.idle.z) * 1.6;
    const speed = (isDragging ? motion.throwOmega : motion.cubeOmega).length();
    const fling = Math.sqrt(clamp01((speed - idle) / (SPIN.maxThrow - idle)));
    spin(fling, isDragging || fling > 0.05, grow);

    charge(motion.charge, motion.isCharging, grow);
    chargeItem.toggleAttribute("data-full", motion.charge === 1);

    const near = (CAMERA.maxDistance - motion.zoom.value) / (CAMERA.maxDistance - CAMERA.minDistance);
    zoom(clamp01(near), Math.abs(motion.zoom.velocity) > 0.05, slide);
  };
};
