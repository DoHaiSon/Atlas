import * as THREE from "three";

const WALK_RADIUS_LIMIT = 32;
const KEYBOARD_SPEED = 7.5;
const TARGET_WALK_SPEED = 8.5;
const ARRIVAL_THRESHOLD = 0.14;

const IGNORED_INPUT_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

function disposeObjectResources(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.geometry) {
      geometries.add(mesh.geometry);
    }
    if (mesh.material) {
      const matList = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const mat of matList) {
        materials.add(mat);
      }
    }
  });
  for (const mat of materials) {
    mat.dispose();
  }
  for (const geo of geometries) {
    geo.dispose();
  }
}

function clampToFloor(x: number, z: number): { x: number; z: number } {
  const dist = Math.hypot(x, z);
  if (dist <= WALK_RADIUS_LIMIT || dist === 0) {
    return { x, z };
  }
  const scale = WALK_RADIUS_LIMIT / dist;
  return { x: x * scale, z: z * scale };
}

/**
 * Stylized astronomer figure navigating the observatory via WASD/arrows or click-to-walk.
 */
export class AstronomerCharacter {
  public readonly group: THREE.Group;
  public readonly targetMarker: THREE.Group;

  private readonly figureBody: THREE.Group;
  private readonly astrolabeRings: THREE.Group;
  private readonly lanternLight: THREE.PointLight;
  private readonly targetRingMat: THREE.MeshBasicMaterial;
  private readonly targetCoreMat: THREE.MeshBasicMaterial;

  private readonly pressedKeys = new Set<string>();
  private keyboardAttached = false;

  private walkTarget: { x: number; z: number } | null = null;
  private targetRingAlpha = 0;
  private elapsed = 0;
  private moveForwardX = 0;
  private moveForwardZ = -1;

  private readonly handleKeyDown = (event: KeyboardEvent): void => {
    if (this.isTypingInFormElement()) {
      return;
    }
    const code = event.code;
    if (
      code === "KeyW" ||
      code === "KeyA" ||
      code === "KeyS" ||
      code === "KeyD" ||
      code === "ArrowUp" ||
      code === "ArrowDown" ||
      code === "ArrowLeft" ||
      code === "ArrowRight"
    ) {
      if (code.startsWith("Arrow")) {
        event.preventDefault();
      }
      this.pressedKeys.add(code);
    }
  };

  private readonly handleKeyUp = (event: KeyboardEvent): void => {
    this.pressedKeys.delete(event.code);
  };

  private readonly handleWindowBlur = (): void => {
    this.pressedKeys.clear();
  };

  constructor() {
    this.group = new THREE.Group();
    this.group.name = "astronomer-character";
    this.group.position.set(0, 0, 7);

    this.figureBody = new THREE.Group();
    this.group.add(this.figureBody);

    // Subtle grounded contact ring under the cloak
    const shadowGeo = new THREE.RingGeometry(0.18, 0.62, 32);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: "#020617",
      transparent: true,
      opacity: 0.48,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const shadowRing = new THREE.Mesh(shadowGeo, shadowMat);
    shadowRing.rotation.x = -Math.PI / 2;
    shadowRing.position.y = 0.015;
    this.group.add(shadowRing);

    // Midnight-gold cloak cone
    const cloakGeo = new THREE.ConeGeometry(0.56, 1.55, 20);
    const cloakMat = new THREE.MeshStandardMaterial({
      color: "#172554",
      emissive: "#1e3a8a",
      emissiveIntensity: 0.22,
      roughness: 0.68,
      metalness: 0.2,
    });
    const cloak = new THREE.Mesh(cloakGeo, cloakMat);
    cloak.position.y = 0.78;
    this.figureBody.add(cloak);

    // Gold hem trim ringing the base of the cloak
    const hemGeo = new THREE.TorusGeometry(0.54, 0.032, 8, 28);
    const brassMat = new THREE.MeshStandardMaterial({
      color: "#d4a64a",
      emissive: "#854d0e",
      emissiveIntensity: 0.3,
      roughness: 0.32,
      metalness: 0.85,
    });
    const hem = new THREE.Mesh(hemGeo, brassMat);
    hem.rotation.x = Math.PI / 2;
    hem.position.y = 0.05;
    this.figureBody.add(hem);

    // Flared midnight-gold shoulder mantle
    const mantleGeo = new THREE.ConeGeometry(0.46, 0.48, 18);
    const mantleMat = new THREE.MeshStandardMaterial({
      color: "#1e293b",
      emissive: "#422006",
      emissiveIntensity: 0.14,
      roughness: 0.62,
      metalness: 0.25,
    });
    const mantle = new THREE.Mesh(mantleGeo, mantleMat);
    mantle.position.y = 1.32;
    this.figureBody.add(mantle);

    const collarGeo = new THREE.TorusGeometry(0.24, 0.028, 8, 24);
    const collar = new THREE.Mesh(collarGeo, brassMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 1.5;
    this.figureBody.add(collar);

    // Ivory head
    const headGeo = new THREE.SphereGeometry(0.24, 18, 18);
    const headMat = new THREE.MeshStandardMaterial({
      color: "#f5efe6",
      emissive: "#fde68a",
      emissiveIntensity: 0.08,
      roughness: 0.52,
      metalness: 0.05,
    });
    const head = new THREE.Mesh(headGeo, headMat);
    head.position.y = 1.72;
    this.figureBody.add(head);

    // Subtle astronomer pointed brim hat silhouette
    const brimGeo = new THREE.TorusGeometry(0.28, 0.035, 8, 24);
    const brim = new THREE.Mesh(brimGeo, cloakMat);
    brim.rotation.x = Math.PI / 2;
    brim.position.y = 1.88;
    this.figureBody.add(brim);

    const hatGeo = new THREE.ConeGeometry(0.24, 0.44, 16);
    const hat = new THREE.Mesh(hatGeo, cloakMat);
    hat.position.y = 2.08;
    this.figureBody.add(hat);

    // Small brass astrolabe lantern floating in front-right
    const lanternGroup = new THREE.Group();
    lanternGroup.position.set(0.56, 1.24, 0.26);
    this.figureBody.add(lanternGroup);

    this.astrolabeRings = new THREE.Group();
    lanternGroup.add(this.astrolabeRings);

    const outerRingGeo = new THREE.TorusGeometry(0.16, 0.018, 8, 22);
    const outerRing = new THREE.Mesh(outerRingGeo, brassMat);
    this.astrolabeRings.add(outerRing);

    const innerRingGeo = new THREE.TorusGeometry(0.125, 0.014, 8, 20);
    const innerRing = new THREE.Mesh(innerRingGeo, brassMat);
    innerRing.rotation.y = Math.PI / 2;
    this.astrolabeRings.add(innerRing);

    const coreGeo = new THREE.SphereGeometry(0.068, 12, 12);
    const coreMat = new THREE.MeshBasicMaterial({ color: "#fde68a" });
    const lanternCore = new THREE.Mesh(coreGeo, coreMat);
    lanternGroup.add(lanternCore);

    this.lanternLight = new THREE.PointLight("#ffcf70", 2.6, 13, 1.5);
    this.lanternLight.position.set(0, 0.04, 0);
    lanternGroup.add(this.lanternLight);

    // Click-to-walk glowing floor target ring placed in world coordinates
    this.targetMarker = new THREE.Group();
    this.targetMarker.name = "astronomer-target-ring";
    this.targetMarker.visible = false;

    const targetRingGeo = new THREE.RingGeometry(0.52, 0.68, 36);
    this.targetRingMat = new THREE.MeshBasicMaterial({
      color: "#fbbf24",
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const targetRing = new THREE.Mesh(targetRingGeo, this.targetRingMat);
    targetRing.rotation.x = -Math.PI / 2;
    targetRing.position.y = 0.024;
    this.targetMarker.add(targetRing);

    const targetCoreGeo = new THREE.CircleGeometry(0.16, 20);
    this.targetCoreMat = new THREE.MeshBasicMaterial({
      color: "#fde68a",
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const targetCore = new THREE.Mesh(targetCoreGeo, this.targetCoreMat);
    targetCore.rotation.x = -Math.PI / 2;
    targetCore.position.y = 0.026;
    this.targetMarker.add(targetCore);
  }

  /**
   * Aligns WASD/arrow forward movement with the current horizontal camera direction.
   */
  public setMoveBasis(forwardX: number, forwardZ: number): void {
    const len = Math.hypot(forwardX, forwardZ);
    if (len < 1e-4) {
      return;
    }
    this.moveForwardX = forwardX / len;
    this.moveForwardZ = forwardZ / len;
  }

  /**
   * Attaches window keyboard listeners for WASD and arrow navigation.
   */
  public attachKeyboard(): void {
    if (this.keyboardAttached || typeof window === "undefined") {
      return;
    }
    window.addEventListener("keydown", this.handleKeyDown);
    window.addEventListener("keyup", this.handleKeyUp);
    window.addEventListener("blur", this.handleWindowBlur);
    this.keyboardAttached = true;
  }

  /**
   * Detaches window keyboard listeners and clears active movement keys.
   */
  public detachKeyboard(): void {
    if (!this.keyboardAttached || typeof window === "undefined") {
      return;
    }
    window.removeEventListener("keydown", this.handleKeyDown);
    window.removeEventListener("keyup", this.handleKeyUp);
    window.removeEventListener("blur", this.handleWindowBlur);
    this.pressedKeys.clear();
    this.keyboardAttached = false;
  }

  /**
   * Commands the astronomer to walk to the given floor coordinates.
   */
  public walkTo(x: number, z: number): void {
    const clamped = clampToFloor(x, z);
    this.walkTarget = clamped;
    this.targetMarker.position.set(clamped.x, 0, clamped.z);
    this.targetMarker.visible = true;
    this.targetRingAlpha = 0.9;
  }

  /**
   * Advances movement, rotation, lantern animation, and target ring fade.
   */
  public update(dt: number): { x: number; z: number; moving: boolean } {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    this.elapsed += safeDt;

    const keyboardDir = this.getKeyboardDirection();
    let dx = 0;
    let dz = 0;
    let moving = false;

    if (keyboardDir.active) {
      // Manual keyboard input takes over immediately from click-to-walk
      this.walkTarget = null;
      dx = keyboardDir.x * KEYBOARD_SPEED * safeDt;
      dz = keyboardDir.z * KEYBOARD_SPEED * safeDt;
      moving = true;
    } else if (this.walkTarget) {
      const toX = this.walkTarget.x - this.group.position.x;
      const toZ = this.walkTarget.z - this.group.position.z;
      const dist = Math.hypot(toX, toZ);
      if (dist <= ARRIVAL_THRESHOLD) {
        this.group.position.x = this.walkTarget.x;
        this.group.position.z = this.walkTarget.z;
        this.walkTarget = null;
      } else {
        const step = Math.min(dist, TARGET_WALK_SPEED * safeDt);
        dx = (toX / dist) * step;
        dz = (toZ / dist) * step;
        moving = true;
      }
    }

    if (moving) {
      const next = clampToFloor(this.group.position.x + dx, this.group.position.z + dz);
      this.group.position.x = next.x;
      this.group.position.z = next.z;

      const targetYaw = Math.atan2(dx, dz);
      let angleDiff = targetYaw - this.group.rotation.y;
      while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
      while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
      this.group.rotation.y += angleDiff * Math.min(1, safeDt * 12);
    }

    // Subtle body bob while walking and calm idle breathing when stationary
    const bobTarget = moving
      ? Math.abs(Math.sin(this.elapsed * 9.5)) * 0.1
      : Math.sin(this.elapsed * 2.1) * 0.025;
    this.figureBody.position.y += (bobTarget - this.figureBody.position.y) * Math.min(1, safeDt * 12);

    // Gentle rotating brass astrolabe lantern and warm light flicker
    this.astrolabeRings.rotation.y += safeDt * 1.15;
    this.astrolabeRings.rotation.x = Math.sin(this.elapsed * 1.3) * 0.35;
    this.lanternLight.intensity = 2.45 + Math.sin(this.elapsed * 4.2) * 0.22;

    // Pulse active target ring and fade it smoothly on arrival
    if (this.walkTarget) {
      const pulse = 0.92 + Math.sin(this.elapsed * 5.2) * 0.12;
      this.targetMarker.scale.set(pulse, 1, pulse);
      this.targetRingAlpha = 0.72 + Math.sin(this.elapsed * 4.5) * 0.18;
    } else if (this.targetRingAlpha > 0) {
      this.targetRingAlpha = Math.max(0, this.targetRingAlpha - safeDt * 2.2);
      const shrink = 0.75 + this.targetRingAlpha * 0.3;
      this.targetMarker.scale.set(shrink, 1, shrink);
    }

    this.targetRingMat.opacity = this.targetRingAlpha * 0.78;
    this.targetCoreMat.opacity = this.targetRingAlpha * 0.42;
    this.targetMarker.visible = this.targetRingAlpha > 0.01;

    return {
      x: this.group.position.x,
      z: this.group.position.z,
      moving,
    };
  }

  /**
   * Returns a copy of the astronomer world position.
   */
  public getPosition(): THREE.Vector3 {
    return this.group.position.clone();
  }

  /**
   * Detaches input listeners and disposes owned GPU resources.
   */
  public dispose(): void {
    this.detachKeyboard();
    disposeObjectResources(this.group);
    disposeObjectResources(this.targetMarker);
  }

  private getKeyboardDirection(): { x: number; z: number; active: boolean } {
    if (this.isTypingInFormElement()) {
      this.pressedKeys.clear();
      return { x: 0, z: 0, active: false };
    }

    let forwardInput = 0;
    let rightInput = 0;

    if (this.pressedKeys.has("KeyW") || this.pressedKeys.has("ArrowUp")) {
      forwardInput += 1;
    }
    if (this.pressedKeys.has("KeyS") || this.pressedKeys.has("ArrowDown")) {
      forwardInput -= 1;
    }
    if (this.pressedKeys.has("KeyD") || this.pressedKeys.has("ArrowRight")) {
      rightInput += 1;
    }
    if (this.pressedKeys.has("KeyA") || this.pressedKeys.has("ArrowLeft")) {
      rightInput -= 1;
    }

    if (forwardInput === 0 && rightInput === 0) {
      return { x: 0, z: 0, active: false };
    }

    // Right vector in XZ plane is (-forwardZ, forwardX)
    const rightX = -this.moveForwardZ;
    const rightZ = this.moveForwardX;

    let worldX = this.moveForwardX * forwardInput + rightX * rightInput;
    let worldZ = this.moveForwardZ * forwardInput + rightZ * rightInput;
    const len = Math.hypot(worldX, worldZ);
    if (len < 1e-4) {
      return { x: 0, z: 0, active: false };
    }
    worldX /= len;
    worldZ /= len;

    return { x: worldX, z: worldZ, active: true };
  }

  private isTypingInFormElement(): boolean {
    if (typeof document === "undefined") {
      return false;
    }
    const active = document.activeElement;
    if (!active) {
      return false;
    }
    return IGNORED_INPUT_TAGS.has(active.tagName.toUpperCase());
  }
}
