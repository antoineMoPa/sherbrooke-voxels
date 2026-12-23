import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { loadVoxelMap } from "./data";
import { IsoCamera } from "./render/isoCamera";
import { VoxelScene } from "./render/voxelScene";
import type { Place } from "./shared/format";
import { renderAbout } from "./ui/about";
import { bindMapControls } from "./ui/controls";
import { Snowfall } from "./ui/snowfall";

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

function createComposer(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): { composer: EffectComposer; bloom: UnrealBloomPass } {
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.55, 0.35, 1);
  composer.addPass(new RenderPass(scene, camera)); composer.addPass(bloom); composer.addPass(new OutputPass());
  return { composer, bloom };
}

function createLabels(places: Place[]): (iso: IsoCamera) => void {
  const labels = places.map((place) => { const element = document.createElement("div"); element.className = "label"; element.textContent = place.name; find("labels").append(element); return { place, element }; });
  const point = new THREE.Vector3();
  return (iso) => {
    const taken: { x: number; y: number }[] = [];
    for (const { place, element } of labels) {
      point.set(place.x, place.z + (place.id === "croix" ? 20 : place.id === "menasen" ? 11 : 12), place.y).project(iso.camera);
      const isShown = iso.zoom > 0.75 && iso.zoom < 7 && Math.abs(point.x) < 1 && Math.abs(point.y) < 1;
      element.hidden = !isShown;
      if (!isShown) continue;
      const x = ((point.x + 1) / 2) * innerWidth, anchor = ((1 - point.y) / 2) * innerHeight - 14; let y = anchor;
      while (taken.some((t) => Math.abs(t.x - x) < 165 && Math.abs(t.y - y) < 24)) y -= 6;
      taken.push({ x, y });
      element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
      element.style.setProperty("--stem", `${14 + anchor - y}px`);
    }
  };
}

async function startMap(): Promise<void> {
  const map = await loadVoxelMap(), { places, columnsX, columnsY } = map.meta;
  const canvas = find<HTMLCanvasElement>("map"), renderer = new THREE.WebGLRenderer({ canvas, powerPreference: "high-performance" });
  const world = new VoxelScene(map), snowfall = new Snowfall(find<HTMLCanvasElement>("snow"));
  const query = new URLSearchParams(location.search), read = (key: string, fallback: number) => Number(query.get(key) ?? fallback);
  const startX = read("x", map.meta.start[0]), startY = read("y", map.meta.start[1]);
  const iso = new IsoCamera({ x: startX, y: startY, z: world.readGroundHeight(startX, startY), zoom: read("zoom", Math.max(0.45, 0.76 * innerHeight / 900 * (innerWidth < 720 ? 0.62 : 1))), quarter: read("quarter", 0) }, { x: columnsX, y: columnsY });
  const { composer, bloom } = createComposer(renderer, world.scene, iso.camera), updateLabels = createLabels(places);

  let sharpest = 2;
  const resize = () => {
    const ratio = Math.min(devicePixelRatio, sharpest);
    renderer.setPixelRatio(ratio); renderer.setSize(innerWidth, innerHeight, false); composer.setPixelRatio(ratio); composer.setSize(innerWidth, innerHeight);
    iso.resize(innerWidth, innerHeight); snowfall.resize(innerWidth, innerHeight);
  };
  addEventListener("resize", resize); resize();
  bindMapControls(canvas, iso);

  const setTime = (time: number) => { world.setTimeOfDay(time); bloom.strength = 0.12 + 0.3 * time; };
  const slider = find<HTMLInputElement>("time"); slider.value = String(read("time", 1)); setTime(Number(slider.value));
  slider.addEventListener("input", () => setTime(Number(slider.value)));
  find("turn-left").onclick = () => iso.turn(-1); find("turn-right").onclick = () => iso.turn(1);
  const snowButton = find("snow-toggle"), setSnow = (isOn: boolean) => { snowfall.isOn = isOn; snowButton.setAttribute("aria-pressed", String(isOn)); };
  setSnow(!matchMedia("(prefers-reduced-motion: reduce)").matches && query.get("snow") !== "0"); snowButton.onclick = () => setSnow(!snowfall.isOn);
  const about = find<HTMLDialogElement>("about"); renderAbout(about, map.meta); find("about-open").onclick = () => about.showModal();
  for (const place of places) {
    const button = document.createElement("button"), note = document.createElement("small");
    button.dataset.place = place.id; button.append(place.name, note); note.textContent = place.note;
    button.onclick = () => { iso.flyTo(place); find("places").querySelectorAll("button").forEach((b) => b.setAttribute("aria-current", String(b === button))); button.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" }); };
    find("places").append(button);
  }
  const start = places.find((p) => p.id === query.get("place"));
  if (start) { iso.flyTo({ ...start, zoom: read("zoom", start.zoom) }); iso.jump(); }

  const needle = find("compass").querySelector("i")!, letter = find("compass").querySelector("b")!;
  const isTouch = matchMedia("(pointer: coarse)").matches; let last = performance.now(), frames = 0; const frameTimes: number[] = [];
  const renderFrame = (now: number) => {
    const delta = Math.min(0.1, (now - last) / 1000); frameTimes.push(now - last); if (frameTimes.length > 60) frameTimes.shift(); last = now;
    if (isTouch && sharpest > 1.25 && frameTimes.length === 60 && world.isSettled() && frameTimes.reduce((a, b) => a + b, 0) / 60 > 30) { sharpest -= 0.375; frameTimes.length = 0; resize(); }   // slower phones trade sharpness for smooth panning
    iso.update(delta); world.updateDetail(iso.camera, iso.zoom * renderer.getPixelRatio()); world.animate(now / 1000, iso.camera);
    composer.render(delta); snowfall.draw(delta, now / 1000); updateLabels(iso);
    needle.style.transform = `rotate(${-iso.bearing}deg)`; letter.style.transform = `rotate(${iso.bearing}deg)`;
    if (++frames > 3 && world.isSettled()) find("loading").classList.add("done");
  };
  renderer.setAnimationLoop(renderFrame);
  Object.assign(window, { voxelMap: { isSettled: () => frames > 5 && world.isSettled(), countVisibleFaces: () => world.countVisibleFaces(), readFrameMs: () => frameTimes.reduce((a, b) => a + b, 0) / Math.max(1, frameTimes.length), iso, cars: world.traffic.simulation.cars } });
}

startMap().catch((error: unknown) => { console.error(error); find("loading").textContent = `La carte n'a pas pu charger : ${error instanceof Error ? error.message : String(error)}`; });
