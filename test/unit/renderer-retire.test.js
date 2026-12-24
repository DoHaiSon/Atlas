import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { disposeObject3D } from "../../src/worlds/kit/renderer.js";

describe("retired materials", () => {
  it("keeps a material for later when a retire set is given, disposes it otherwise", () => {
    const mesh = () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    const kept = mesh();
    let disposed = 0;
    kept.material.addEventListener("dispose", () => (disposed += 1));
    const retired = new Set();
    disposeObject3D(kept, retired);
    expect(disposed).toBe(0);
    expect(retired.has(kept.material)).toBe(true);

    const gone = mesh();
    let goneDisposed = 0;
    gone.material.addEventListener("dispose", () => (goneDisposed += 1));
    disposeObject3D(gone);
    expect(goneDisposed).toBe(1);
  });
});
