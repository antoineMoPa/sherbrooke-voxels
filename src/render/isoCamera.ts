import * as THREE from "three";

const ELEVATION = Math.atan(1 / Math.SQRT2);
const DISTANCE = 8000;
export const MIN_ZOOM = 0.18, MAX_ZOOM = 60;
interface View { x: number; y: number; z: number; zoom: number; quarter: number }

/** True isometric camera: pan, zoom to cursor and quarter turns, all eased. Zoom = CSS pixels per 2 m voxel. */
export class IsoCamera {
  readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, DISTANCE * 3);
  private readonly target: View; private readonly view: View;
  private width = 1; private height = 1;

  constructor(start: View, private readonly limits: { x: number; y: number }) { this.target = { ...start }; this.view = { ...start }; }

  resize(width: number, height: number): void { this.width = width; this.height = height; this.apply(); }
  /** Compass bearing the camera looks toward, in degrees. */
  get bearing(): number { return 225 + this.view.quarter * 90; }
  get zoom(): number { return this.view.zoom; }

  private getAxes(): { right: THREE.Vector2; forward: THREE.Vector2 } {
    const a = (this.bearing * Math.PI) / 180, forward = new THREE.Vector2(Math.sin(a), -Math.cos(a));
    return { forward, right: new THREE.Vector2(-forward.y, forward.x) };
  }

  pan(dx: number, dy: number, eased = false): void {
    const { right, forward } = this.getAxes(), sx = -dx / this.view.zoom, sy = dy / this.view.zoom / Math.sin(ELEVATION);
    for (const v of eased ? [this.target] : [this.target, this.view]) {
      v.x = THREE.MathUtils.clamp(v.x + right.x * sx + forward.x * sy, 0, this.limits.x);
      v.y = THREE.MathUtils.clamp(v.y + right.y * sx + forward.y * sy, 0, this.limits.y);
    }
  }

  zoomAt(factor: number, px: number, py: number): void {
    const next = THREE.MathUtils.clamp(this.target.zoom * factor, MIN_ZOOM, MAX_ZOOM), real = next / this.target.zoom;
    const { right, forward } = this.getAxes(), dx = (px - this.width / 2) / this.target.zoom, dy = -(py - this.height / 2) / this.target.zoom / Math.sin(ELEVATION), k = 1 - 1 / real;
    this.target.x += (right.x * dx + forward.x * dy) * k; this.target.y += (right.y * dx + forward.y * dy) * k; this.target.zoom = next;
  }

  turn(quarters: number): void { this.target.quarter += quarters; }
  flyTo(place: { x: number; y: number; z: number; zoom: number }): void { Object.assign(this.target, { x: place.x, y: place.y, z: place.z, zoom: place.zoom }); }
  jump(): void { Object.assign(this.view, this.target); this.apply(); }

  update(delta: number): void {
    const k = 1 - Math.exp(-delta * 6);
    for (const key of ["x", "y", "z", "quarter"] as const) this.view[key] += (this.target[key] - this.view[key]) * k;
    this.view.zoom *= (this.target.zoom / this.view.zoom) ** k;
    this.apply();
  }

  private apply(): void {
    const { x, y, z, zoom } = this.view, { forward } = this.getAxes(), flat = Math.cos(ELEVATION) * DISTANCE, c = this.camera;
    c.left = -this.width / 2 / zoom; c.right = -c.left; c.top = this.height / 2 / zoom; c.bottom = -c.top;
    c.position.set(x - forward.x * flat, z + Math.sin(ELEVATION) * DISTANCE, y - forward.y * flat);
    c.lookAt(x, z, y); c.updateProjectionMatrix(); c.updateMatrixWorld();
  }
}
