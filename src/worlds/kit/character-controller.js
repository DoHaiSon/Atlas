import * as THREE from "three";

const CAMERA_MODES = Object.freeze(["orbit", "walkthrough", "isometric"]);
const IGNORED_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

/**
 * Clamp a numeric value between inclusive minimum and maximum bounds.
 *
 * Parameters
 * ----------
 * value
 *     Input numeric value.
 * min
 *     Lower inclusive bound.
 * max
 *     Upper inclusive bound.
 *
 * Returns
 * -------
 * clamped
 *     Value clamped to the interval [min, max].
 */
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Wrap an angle difference into the range [-PI, PI].
 *
 * Parameters
 * ----------
 * angle
 *     Angle in radians.
 *
 * Returns
 * -------
 * wrapped
 *     Equivalent angle in radians within [-PI, PI].
 */
function normalizeAngle(angle) {
  let result = angle;
  while (result > Math.PI) result -= Math.PI * 2;
  while (result < -Math.PI) result += Math.PI * 2;
  return result;
}

/**
 * Controller moving a character group via keyboard, click-to-walk, or touch joystick.
 */
export class CharacterController {
  /**
   * Create a character controller bound to a Three.js character group.
   *
   * Parameters
   * ----------
   * characterGroup
   *     Three.js Group returned by buildCharacter.
   * options
   *     Optional settings for speed, turnSpeed, bounds, mode, cameraOffset,
   *     isoOffset, and listenKeyboard.
   */
  constructor(characterGroup, options = {}) {
    this.character = characterGroup;
    this.speed = options.speed ?? 6.8;
    this.turnSpeed = options.turnSpeed ?? 10;
    this.bounds = {
      minX: options.bounds?.minX ?? -26,
      maxX: options.bounds?.maxX ?? 26,
      minZ: options.bounds?.minZ ?? -26,
      maxZ: options.bounds?.maxZ ?? 26,
    };
    this.mode = CAMERA_MODES.includes(options.mode) ? options.mode : "orbit";
    this.cameraOffset = options.cameraOffset
      ? options.cameraOffset.clone()
      : new THREE.Vector3(0, 6.2, 8.8);
    this.isoOffset = options.isoOffset
      ? options.isoOffset.clone()
      : new THREE.Vector3(14, 15, 14);

    this.keys = new Set();
    this.joystick = { x: 0, y: 0 };
    this.walkTarget = null;
    this.walkPhase = 0;
    this.forwardVec = new THREE.Vector3();
    this.rightVec = new THREE.Vector3();
    this.desiredCameraPos = new THREE.Vector3();
    this.desiredTargetPos = new THREE.Vector3();
    this.upVec = new THREE.Vector3(0, 1, 0);
    this.listenKeyboard = options.listenKeyboard !== false;

    this.handleKeyDown = this.onKeyDown.bind(this);
    this.handleKeyUp = this.onKeyUp.bind(this);
    this.handleBlur = this.onBlur.bind(this);

    if (this.listenKeyboard && typeof globalThis.window !== "undefined") {
      globalThis.window.addEventListener("keydown", this.handleKeyDown);
      globalThis.window.addEventListener("keyup", this.handleKeyUp);
      globalThis.window.addEventListener("blur", this.handleBlur);
    }
  }

  /**
   * Check whether a keyboard event originates from an editable form element.
   *
   * Parameters
   * ----------
   * event
   *     DOM keyboard event.
   *
   * Returns
   * -------
   * ignored
   *     True when the event target is an input, textarea, select, or editable node.
   */
  shouldIgnoreKeyEvent(event) {
    // Arrow keys already used to step between items (kit/interaction.js).
    if (event?.defaultPrevented) {
      return true;
    }
    const target = event?.target;
    if (!target) {
      return false;
    }
    const tag = typeof target.tagName === "string" ? target.tagName.toUpperCase() : "";
    if (IGNORED_TAGS.has(tag)) {
      return true;
    }
    return Boolean(target.isContentEditable);
  }

  /**
   * Record pressed movement keys and cancel any pending click-to-walk target.
   *
   * Parameters
   * ----------
   * event
   *     DOM keydown event.
   */
  onKeyDown(event) {
    if (this.shouldIgnoreKeyEvent(event)) {
      return;
    }
    const key = typeof event.key === "string" ? event.key.toLowerCase() : "";
    if (
      key === "w" ||
      key === "a" ||
      key === "s" ||
      key === "d" ||
      key === "arrowup" ||
      key === "arrowdown" ||
      key === "arrowleft" ||
      key === "arrowright"
    ) {
      this.keys.add(key);
      this.walkTarget = null;
    }
  }

  /**
   * Release tracked movement keys on keyup.
   *
   * Parameters
   * ----------
   * event
   *     DOM keyup event.
   */
  onKeyUp(event) {
    const key = typeof event.key === "string" ? event.key.toLowerCase() : "";
    this.keys.delete(key);
  }

  /**
   * Clear all held keys when the browser window loses focus.
   */
  onBlur() {
    this.keys.clear();
    this.joystick.x = 0;
    this.joystick.y = 0;
  }

  /**
   * Set a ground destination for pointer click-to-walk navigation.
   *
   * Parameters
   * ----------
   * x
   *     Target world X coordinate.
   * z
   *     Target world Z coordinate.
   */
  walkTo(x, z) {
    this.walkTarget = {
      x: clamp(Number(x) || 0, this.bounds.minX, this.bounds.maxX),
      z: clamp(Number(z) || 0, this.bounds.minZ, this.bounds.maxZ),
    };
  }

  /**
   * Cancel any active click-to-walk destination.
   */
  clearTarget() {
    this.walkTarget = null;
  }

  /**
   * Update normalized virtual joystick input from touch controls.
   *
   * Parameters
   * ----------
   * dx
   *     Horizontal input in [-1, 1] where positive moves right.
   * dy
   *     Vertical input in [-1, 1] where negative or up moves forward.
   */
  setJoystickVector(dx, dy) {
    let x = Number(dx) || 0;
    let y = Number(dy) || 0;
    const len = Math.hypot(x, y);
    if (len > 1) {
      x /= len;
      y /= len;
    }
    this.joystick.x = x;
    this.joystick.y = y;
    if (Math.abs(x) > 0.05 || Math.abs(y) > 0.05) {
      this.walkTarget = null;
    }
  }

  /**
   * Switch the active camera following mode.
   *
   * Parameters
   * ----------
   * mode
   *     One of "orbit", "walkthrough", or "isometric".
   */
  setCameraMode(mode) {
    if (CAMERA_MODES.includes(mode)) {
      this.mode = mode;
    }
  }

  /**
   * Return the active camera mode string.
   *
   * Returns
   * -------
   * mode
   *     Current mode name.
   */
  getCameraMode() {
    return this.mode;
  }

  /**
   * Read the character's current horizontal coordinates.
   *
   * Returns
   * -------
   * position
   *     Object containing x and z world coordinates.
   */
  getPosition() {
    return {
      x: this.character?.position?.x ?? 0,
      z: this.character?.position?.z ?? 0,
    };
  }

  /**
   * Compute horizontal movement direction from active keyboard and joystick input.
   *
   * Parameters
   * ----------
   * camera
   *     Optional active Three.js camera used for screen-aligned steering.
   *
   * Returns
   * -------
   * move
   *     Normalized XZ movement vector object with x, z, and active flag.
   */
  computeManualMove(camera) {
    let inputX = this.joystick.x;
    let inputY = -this.joystick.y;

    if (this.keys.has("a") || this.keys.has("arrowleft")) inputX -= 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) inputX += 1;
    if (this.keys.has("w") || this.keys.has("arrowup")) inputY += 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) inputY -= 1;

    const mag = Math.hypot(inputX, inputY);
    if (mag < 0.04) {
      return { x: 0, z: 0, active: false };
    }
    const nx = inputX / Math.max(1, mag);
    const ny = inputY / Math.max(1, mag);

    if (camera && typeof camera.getWorldDirection === "function") {
      camera.getWorldDirection(this.forwardVec);
      this.forwardVec.y = 0;
      if (this.forwardVec.lengthSq() > 1e-6) {
        this.forwardVec.normalize();
      } else {
        this.forwardVec.set(0, 0, -1);
      }
      this.rightVec.crossVectors(this.forwardVec, this.upVec).normalize();
    } else {
      this.forwardVec.set(0, 0, -1);
      this.rightVec.set(1, 0, 0);
    }

    const moveX = this.rightVec.x * nx + this.forwardVec.x * ny;
    const moveZ = this.rightVec.z * nx + this.forwardVec.z * ny;
    const moveLen = Math.hypot(moveX, moveZ);
    if (moveLen < 1e-5) {
      return { x: 0, z: 0, active: false };
    }
    return {
      x: moveX / moveLen,
      z: moveZ / moveLen,
      active: true,
    };
  }

  /**
   * Animate limb swing and subtle bounce proportional to walking state.
   *
   * Parameters
   * ----------
   * dt
   *     Delta time in seconds.
   * moving
   *     True when the character is advancing across the ground.
   */
  animatePose(dt, moving) {
    const parts = this.character?.userData?.parts;
    if (!parts) {
      return;
    }
    if (moving) {
      this.walkPhase += dt * 9.5;
      const swing = Math.sin(this.walkPhase) * 0.45;
      parts.leftLeg.rotation.x = swing;
      parts.rightLeg.rotation.x = -swing;
      parts.leftArm.rotation.x = -swing * 0.6;
      parts.rightArm.rotation.x = swing * 0.35;
      this.character.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.06;
    } else {
      const relax = Math.min(1, dt * 8);
      parts.leftLeg.rotation.x *= 1 - relax;
      parts.rightLeg.rotation.x *= 1 - relax;
      parts.leftArm.rotation.x *= 1 - relax;
      parts.rightArm.rotation.x *= 1 - relax;
      this.character.position.y *= 1 - relax;
    }
  }

  /**
   * Advance movement, rotation, limb pose, and camera tracking for one frame.
   *
   * Parameters
   * ----------
   * dt
   *     Frame delta time in seconds.
   * camera
   *     Optional Three.js camera for directional input and follow modes.
   * controls
   *     Optional OrbitControls whose target tracks the character in follow modes.
   *
   * Returns
   * -------
   * state
   *     Object containing updated x, z coordinates and moving boolean.
   */
  update(dt, camera = null, controls = null) {
    const safeDt = Math.min(0.05, Math.max(0, Number(dt) || 0));
    const pos = this.character.position;
    let dirX = 0;
    let dirZ = 0;
    let moving = false;

    const manual = this.computeManualMove(camera);
    if (manual.active) {
      dirX = manual.x;
      dirZ = manual.z;
      moving = true;
    } else if (this.walkTarget) {
      const dx = this.walkTarget.x - pos.x;
      const dz = this.walkTarget.z - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.18) {
        dirX = dx / dist;
        dirZ = dz / dist;
        moving = true;
        const step = Math.min(dist, this.speed * safeDt);
        pos.x = clamp(pos.x + dirX * step, this.bounds.minX, this.bounds.maxX);
        pos.z = clamp(pos.z + dirZ * step, this.bounds.minZ, this.bounds.maxZ);
      } else {
        this.walkTarget = null;
      }
    }

    if (manual.active && safeDt > 0) {
      pos.x = clamp(
        pos.x + dirX * this.speed * safeDt,
        this.bounds.minX,
        this.bounds.maxX,
      );
      pos.z = clamp(
        pos.z + dirZ * this.speed * safeDt,
        this.bounds.minZ,
        this.bounds.maxZ,
      );
    }

    if (moving && safeDt > 0) {
      const targetYaw = Math.atan2(dirX, dirZ);
      const diff = normalizeAngle(targetYaw - this.character.rotation.y);
      this.character.rotation.y += diff * Math.min(1, this.turnSpeed * safeDt);
    }

    this.animatePose(safeDt, moving);

    if (camera && controls && safeDt > 0) {
      const lerpFactor = Math.min(1, safeDt * 4.5);
      if (this.mode === "walkthrough") {
        const yaw = this.character.rotation.y;
        const behindX = pos.x - Math.sin(yaw) * this.cameraOffset.z;
        const behindZ = pos.z - Math.cos(yaw) * this.cameraOffset.z;
        this.desiredCameraPos.set(behindX, pos.y + this.cameraOffset.y, behindZ);
        this.desiredTargetPos.set(pos.x, pos.y + 1.35, pos.z);
        camera.position.lerp(this.desiredCameraPos, lerpFactor);
        controls.target.lerp(this.desiredTargetPos, lerpFactor);
      } else if (this.mode === "isometric") {
        this.desiredCameraPos.set(
          pos.x + this.isoOffset.x,
          pos.y + this.isoOffset.y,
          pos.z + this.isoOffset.z,
        );
        this.desiredTargetPos.set(pos.x, pos.y + 1.0, pos.z);
        camera.position.lerp(this.desiredCameraPos, lerpFactor);
        controls.target.lerp(this.desiredTargetPos, lerpFactor);
      }
    }

    return {
      x: +pos.x.toFixed(4),
      z: +pos.z.toFixed(4),
      moving,
    };
  }

  /**
   * Remove keyboard and window blur listeners attached by this controller.
   */
  dispose() {
    if (this.listenKeyboard && typeof globalThis.window !== "undefined") {
      globalThis.window.removeEventListener("keydown", this.handleKeyDown);
      globalThis.window.removeEventListener("keyup", this.handleKeyUp);
      globalThis.window.removeEventListener("blur", this.handleBlur);
    }
    this.keys.clear();
  }
}
