// The cube's motion model: an idle tumble, direct drag and throw, a press that
// charges up and releases a pulse, a zoom spring, and the S at the core that
// keeps turning back to face the viewer. Pure state with no rendering, so it
// can be unit tested.

import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import {
  CAMERA,
  CORE,
  CORE_SPRING,
  FLOAT,
  GRAB,
  PRESS,
  PULSE,
  SOLID,
  SPIN,
  ZOOM,
} from "../constants.js";
import { restingQuaternion } from "./solids.js";
import { approachFactor, stepSpring } from "./spring.js";
import { integrateRotation, stepRotationSpring } from "./rotation.js";

// A pulse this old has faded out completely. Kept finite for the shaders.
const IDLE_PULSE_TIME = 1000;

const ORIGIN = new Vector3();
const UP = new Vector3(0, 1, 0);
const _idle = new Vector3();
const _instant = new Vector3();
const _kick = new Vector3();
const _lookAt = new Matrix4();
const _sway = new Quaternion();
const _swayEuler = new Euler();
const _spin = new Quaternion();
const _coreTarget = new Quaternion();
const _coreSpring = { ...CORE_SPRING, driveOmega: null };

/**
 * @param {Object} [options]
 * @param {boolean} [options.reducedMotion] - Calmer idle motion
 * @returns {Object} Motion state
 */
export const createMotion = ({ reducedMotion = false } = {}) => {
  return {
    // Start mostly face-on so the S reads cleanly before the tumble turns it
    cubeQuaternion: restingQuaternion(SOLID.form),
    cubeOmega: new Vector3(SPIN.idle.x, SPIN.idle.y, SPIN.idle.z),
    throwOmega: new Vector3(),
    coreQuaternion: null, // Set on the first step, facing the camera
    coreOmega: new Vector3(),
    // Integrated rather than taken from the clock, so a change to CORE.spin or
    // CORE.swaySpeed carries on smoothly instead of jumping
    coreSpin: 0, // Radians the S has turned through on its own
    swayPhase: 0, // Seconds of rocking, at CORE.swaySpeed
    glowPhase: 0, // Radians into the S's breath, at CORE.breatheSpeed
    scale: { value: 1, velocity: 0 },
    zoom: { value: CAMERA.distance, velocity: 0 },
    zoomTarget: CAMERA.distance,
    charge: 0, // 0..1 while a press is held
    isCharging: false,
    pulse: { time: IDLE_PULSE_TIME, strength: 0 },
    floatOffset: 0,
    // How far off its place the solid has been pulled, across and up
    lean: { x: { value: 0, velocity: 0 }, y: { value: 0, velocity: 0 } },
    motionScale: reducedMotion ? 0.35 : 1,
  };
};

/** A press started: begin charging. */
export const pressMotion = (motion) => {
  motion.isCharging = true;
};

/** The press turned into a drag: drop the charge. */
export const cancelCharge = (motion) => {
  motion.isCharging = false;
};

/**
 * The press ended. A drag throws the cube; a click releases a pulse whose
 * strength grows with how long the press was held. A cancelled press (the
 * browser took the touch over to scroll) does neither.
 * @param {Object} motion
 * @param {{wasDrag: boolean, cancelled?: boolean}} release
 * @param {Function} [random] - Source of randomness for the spin kick
 * @returns {number} Pulse strength, or 0 for a throw or a cancel
 */
export const releaseMotion = (motion, { wasDrag, cancelled = false }, random = Math.random) => {
  motion.isCharging = false;

  if (cancelled) {
    motion.throwOmega.set(0, 0, 0);
    motion.charge = 0;
    return 0;
  }

  if (wasDrag) {
    motion.cubeOmega.copy(motion.throwOmega).clampLength(0, SPIN.maxThrow);
    motion.throwOmega.set(0, 0, 0);
    motion.charge = 0;
    return 0;
  }

  const strength = PULSE.minStrength + (1 - PULSE.minStrength) * motion.charge;
  motion.charge = 0;
  motion.scale.velocity += PRESS.kick * strength;

  // Flick the cube around a mostly vertical axis
  _kick.set(random() * 2 - 1, 1.5, random() * 2 - 1).normalize();
  motion.cubeOmega.addScaledVector(_kick, SPIN.clickSpin * strength);

  motion.pulse.time = 0;
  motion.pulse.strength = strength;
  return strength;
};

/**
 * Applies one frame of dragging. The cube follows the pointer directly while
 * a smoothed angular velocity is tracked for the throw.
 * @param {Object} motion
 * @param {Vector3} rotation - World-space axis * angle dragged this frame
 * @param {number} dt - Seconds
 */
export const dragMotion = (motion, rotation, dt) => {
  integrateRotation(motion.cubeQuaternion, rotation, 1);
  if (dt <= 0) return;
  _instant.copy(rotation).divideScalar(dt);
  motion.throwOmega.lerp(_instant, approachFactor(SPIN.throwSmoothing, dt));
};

/**
 * Moves the zoom target by a wheel delta.
 * @param {Object} motion
 * @param {number} wheelDelta - Pixels; positive zooms out
 */
export const zoomMotion = (motion, wheelDelta) => {
  motion.zoomTarget = Math.min(
    CAMERA.maxDistance,
    Math.max(CAMERA.minDistance, motion.zoomTarget + wheelDelta * ZOOM.sensitivity)
  );
};

/**
 * Advances everything by one frame.
 * @param {Object} motion
 * @param {Object} frame
 * @param {number} frame.dt - Seconds since the last frame
 * @param {number} frame.time - Seconds since start
 * @param {boolean} frame.isDragging
 * @param {Vector3} frame.cameraPosition
 * @returns {Object} motion
 */
export const stepMotion = (motion, { dt, time, isDragging, cameraPosition }) => {
  if (motion.isCharging) {
    motion.charge = Math.min(1, motion.charge + dt / PRESS.chargeTime);
  } else {
    motion.charge = Math.max(0, motion.charge - dt * 4);
  }

  // A held solid comes to rest in your hand; let go, it settles back towards a
  // slowly varying idle tumble
  if (!isDragging && motion.isCharging) {
    motion.cubeOmega.multiplyScalar(Math.exp(-GRAB.brake * dt));
    integrateRotation(motion.cubeQuaternion, motion.cubeOmega, dt);
  } else if (!isDragging) {
    _idle
      .set(
        SPIN.idle.x * (1 + 0.35 * Math.sin(time * 0.13)),
        SPIN.idle.y * (1 + 0.25 * Math.sin(time * 0.09 + 1)),
        SPIN.idle.z * (1 + 0.5 * Math.sin(time * 0.11 + 2))
      )
      .multiplyScalar(motion.motionScale);
    motion.cubeOmega.lerp(_idle, approachFactor(SPIN.relaxRate, dt));
    integrateRotation(motion.cubeQuaternion, motion.cubeOmega, dt);
  }

  // Squash while charging; the release kick makes it wobble
  const charge = smoothstep01(motion.charge);
  stepSpring(
    motion.scale,
    isDragging ? 1 + GRAB.lift : 1 - PRESS.squash * charge,
    PRESS.stiffness,
    PRESS.damping,
    dt
  );

  stepLean(motion, isDragging, dt);

  stepSpring(motion.zoom, motion.zoomTarget, ZOOM.stiffness, ZOOM.damping, dt);

  // The S turns to face the camera, but the cube's spin drags it along
  motion.coreSpin = (motion.coreSpin + CORE.spin * motion.motionScale * dt) % (2 * Math.PI);
  motion.swayPhase += CORE.swaySpeed * dt;
  motion.glowPhase = (motion.glowPhase + 2 * Math.PI * CORE.breatheSpeed * dt) % (2 * Math.PI);
  coreTarget(cameraPosition, motion, _coreTarget);
  if (!motion.coreQuaternion) motion.coreQuaternion = _coreTarget.clone();
  Object.assign(_coreSpring, CORE_SPRING);
  _coreSpring.driveOmega = isDragging ? motion.throwOmega : motion.cubeOmega;
  stepRotationSpring(
    motion.coreQuaternion,
    motion.coreOmega,
    _coreTarget,
    _coreSpring,
    dt
  );

  motion.pulse.time = Math.min(motion.pulse.time + dt, IDLE_PULSE_TIME);
  motion.floatOffset =
    Math.sin(time * FLOAT.speed) * FLOAT.amplitude * motion.motionScale;
  return motion;
};

// Dragging right spins about the up axis and dragging down about the right
// one, so the spin says which way the hand is going. Reduced motion keeps the
// solid in its place
const stepLean = (motion, isDragging, dt) => {
  const reach = isDragging && motion.motionScale === 1 ? GRAB.lean : 0;
  const clamp = (v) => Math.max(-GRAB.maxLean, Math.min(GRAB.maxLean, v));
  const { x, y } = motion.lean;
  stepSpring(x, clamp(motion.throwOmega.y * reach), GRAB.stiffness, GRAB.damping, dt);
  stepSpring(y, clamp(-motion.throwOmega.x * reach), GRAB.stiffness, GRAB.damping, dt);
};

/** Hermite ease for 0..1 values. */
export const smoothstep01 = (x) => {
  return x * x * (3 - 2 * x);
};

// Orientation that points the letter's front (+Z) at the camera, turned
// about its upright axis by its own spin, and rocked gently
const coreTarget = (cameraPosition, motion, out) => {
  _lookAt.lookAt(cameraPosition, ORIGIN, UP);
  out.setFromRotationMatrix(_lookAt);
  const phase = motion.swayPhase;
  const sway = CORE.sway * motion.motionScale;
  _swayEuler.set(Math.sin(phase * 0.43) * sway * 0.5, Math.sin(phase * 0.61) * sway, 0);
  _spin.setFromAxisAngle(UP, motion.coreSpin);
  return out.multiply(_spin).multiply(_sway.setFromEuler(_swayEuler));
};
