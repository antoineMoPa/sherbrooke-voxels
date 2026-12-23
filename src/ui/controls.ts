import type { IsoCamera } from "../render/isoCamera";

/** Wires mouse, touch and keyboard to the camera. */
export function bindMapControls(canvas: HTMLCanvasElement, iso: IsoCamera): void {
  const pointers = new Map<number, { x: number; y: number }>();
  canvas.addEventListener("pointerdown", (e) => { canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); });
  canvas.addEventListener("pointermove", (e) => {
    const last = pointers.get(e.pointerId); if (!last) return;
    const other = [...pointers].find(([id]) => id !== e.pointerId)?.[1];
    if (other) {
      const before = Math.hypot(last.x - other.x, last.y - other.y), after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
      if (before > 0) iso.zoomAt(after / before, (e.clientX + other.x) / 2, (e.clientY + other.y) / 2);
    }
    const share = pointers.size > 1 ? 0.5 : 1;
    iso.pan((e.clientX - last.x) * share, (e.clientY - last.y) * share);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  const release = (e: PointerEvent) => pointers.delete(e.pointerId);
  canvas.addEventListener("pointerup", release); canvas.addEventListener("pointercancel", release);
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); iso.zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0016)), e.clientX, e.clientY); }, { passive: false });
  window.addEventListener("keydown", (e) => {
    if (e.target instanceof HTMLInputElement || document.querySelector("dialog[open]")) return;
    const step = 90, middle = [innerWidth / 2, innerHeight / 2] as const;
    const actions: Record<string, () => void> = {
      ArrowLeft: () => iso.pan(step, 0, true), ArrowRight: () => iso.pan(-step, 0, true), ArrowUp: () => iso.pan(0, step, true), ArrowDown: () => iso.pan(0, -step, true),
      "+": () => iso.zoomAt(1.4, ...middle), "=": () => iso.zoomAt(1.4, ...middle), "-": () => iso.zoomAt(1 / 1.4, ...middle), q: () => iso.turn(-1), e: () => iso.turn(1),
    };
    const action = actions[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (action) { e.preventDefault(); action(); }
  });
}
