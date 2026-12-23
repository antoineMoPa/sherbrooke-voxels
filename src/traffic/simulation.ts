import { ROAD_CELL } from "../shared/format";

/** One driving direction of a street stretch. Lengths are in metres. */
export interface Lane { from: number; to: number; points: Float32Array; along: Float32Array; length: number; limit: number; traffic: number; offset: number; twin: number }
export interface RoadGraph { lanes: Lane[]; /** Lanes leaving each junction. */ exits: number[][]; /** Street stretches meeting at each junction. */ degree: number[]; isBorder: boolean[] }
export interface Car { lane: number; next: number; s: number; speed: number; waited: number; swerve: number; pace: number; x: number; y: number; z: number; heading: number }

const KMH = 1 / 3.6, ACCELERATION = 2.2, BRAKING = 3.5, CAR_SPACE = 7.5, STOP_LINE = 5, CLAIM_DISTANCE = 14, CLEAR_DISTANCE = 9, PATIENCE = 6, BORDER = 60;

/** Reads roads.bin into lanes that keep to the right. */
export function buildRoadGraph(data: Uint16Array, mapWidth: number, mapDepth: number): RoadGraph {
  const lanes: Lane[] = [], exits: number[][] = [], degree: number[] = [], isBorder: boolean[] = [], junctions = new Map<string, number>();
  const findJunction = (x: number, y: number) => { const key = `${x},${y}`; let id = junctions.get(key); if (id === undefined) { id = exits.length; junctions.set(key, id); exits.push([]); degree.push(0); const u = x * ROAD_CELL, v = y * ROAD_CELL; isBorder.push(u < BORDER || v < BORDER || u > mapWidth - BORDER || v > mapDepth - BORDER); } return id; };
  const addLane = (points: Float32Array, from: number, to: number, limit: number, traffic: number, offset: number, twin: number) => {
    const n = points.length / 3, along = new Float32Array(n);
    for (let i = 1; i < n; i++) along[i] = along[i - 1]! + Math.hypot(points[i * 3]! - points[i * 3 - 3]!, points[i * 3 + 1]! - points[i * 3 - 2]!);
    exits[from]!.push(lanes.length); lanes.push({ from, to, points, along, length: along[n - 1]!, limit, traffic, offset, twin });
  };
  for (let o = 0; o < data.length; ) {
    const limit = data[o]! * KMH, isOneWay = (data[o + 1]! & 1) === 1, traffic = data[o + 1]! >> 1, width = data[o + 2]! / 10, n = data[o + 3]!, first = o + 4, last = first + (n - 1) * 3, forward = new Float32Array(n * 3), backward = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) { forward[i * 3 + c] = data[first + i * 3 + c]! * ROAD_CELL; backward[(n - 1 - i) * 3 + c] = forward[i * 3 + c]!; }
    const a = findJunction(data[first]!, data[first + 1]!), b = findJunction(data[last]!, data[last + 1]!); degree[a]!++; degree[b]!++;
    const id = lanes.length; addLane(forward, a, b, limit, traffic, isOneWay ? 0 : width / 4, isOneWay ? -1 : id + 1); if (!isOneWay) addLane(backward, b, a, limit, traffic, width / 4, id);
    o = last + 3;
  }
  return { lanes, exits, degree, isBorder };
}

/** Position and heading at a distance along a lane, already shifted to the right-hand side. */
export function locateOnLane(lane: Lane, s: number, swerve = 0): { x: number; y: number; z: number; heading: number } {
  const { along, points } = lane; let i = 1; while (i < along.length - 1 && along[i]! < s) i++;
  const span = along[i]! - along[i - 1]! || 1, t = Math.min(1, Math.max(0, (s - along[i - 1]!) / span)), p = (i - 1) * 3, dx = points[p + 3]! - points[p]!, dy = points[p + 4]! - points[p + 1]!, l = Math.hypot(dx, dy) || 1, side = lane.offset + swerve;
  return { x: points[p]! + dx * t - (dy / l) * side, y: points[p + 1]! + dy * t + (dx / l) * side, z: points[p + 2]! + (points[p + 5]! - points[p + 2]!) * t, heading: Math.atan2(dy, dx) };
}

function wrapAngle(a: number): number { return Math.atan2(Math.sin(a), Math.cos(a)); }

/** Moves cars along the lanes: they follow the car ahead, slow for turns and take junctions one at a time. */
export class TrafficSimulation {
  readonly cars: Car[] = [];
  /** Cars on each lane, leader first. */
  private readonly queues: number[][]; private readonly holders = new Map<number, number>(); private readonly startWeights: Float64Array;

  constructor(readonly graph: RoadGraph, count: number, private readonly random: () => number = Math.random) {
    this.queues = graph.lanes.map(() => []); this.startWeights = new Float64Array(graph.lanes.length); let sum = 0;
    graph.lanes.forEach((lane, i) => { sum += lane.length * lane.traffic; this.startWeights[i] = sum; });
    for (let i = 0; i < count && sum > 0; i++) { this.cars.push({ lane: 0, next: 0, s: 0, speed: 0, waited: 0, swerve: 0, pace: 0.85 + 0.25 * random(), x: 0, y: 0, z: 0, heading: 0 }); if (!this.placeCar(i, false)) { this.cars.pop(); break; } }
  }

  /** Puts a car on a random free spot, busier streets first. */
  private placeCar(index: number, isEntering: boolean): boolean {
    const car = this.cars[index]!, total = this.startWeights.at(-1)!;
    for (let attempt = 0; attempt < 60; attempt++) {
      const pick = this.random() * total; let low = 0, high = this.startWeights.length - 1; while (low < high) { const middle = (low + high) >> 1; if (this.startWeights[middle]! < pick) low = middle + 1; else high = middle; }
      const lane = this.graph.lanes[low]!, queue = this.queues[low]!; if (lane.length < 12 || (isEntering && !this.graph.isBorder[lane.from] && attempt < 50)) continue;
      const s = isEntering ? 0 : this.random() * (lane.length - 6), at = queue.findIndex((c) => this.cars[c]!.s < s), slot = at < 0 ? queue.length : at;
      if (queue.some((c) => Math.abs(this.cars[c]!.s - s) < CAR_SPACE)) continue;
      queue.splice(slot, 0, index); car.lane = low; car.s = s; car.speed = lane.limit * 0.6; car.waited = 0; this.chooseNext(car, lane); Object.assign(car, locateOnLane(lane, s, car.swerve)); return true;
    }
    return false;
  }

  private measureTurn(from: Lane, to: Lane): number { return Math.abs(wrapAngle(locateOnLane(to, 0).heading - locateOnLane(from, from.length).heading)); }

  /** Picks the next street: busy and straight ones are likelier. A U-turn happens only at a dead end. */
  private chooseNext(car: Car, lane: Lane): void {
    const options = this.graph.exits[lane.to]!.filter((id) => id !== lane.twin); if (!options.length) { car.next = lane.twin; return; }
    const weights = options.map((id) => { const next = this.graph.lanes[id]!; return next.traffic * (0.25 + Math.max(0, Math.cos(this.measureTurn(lane, next))) * 1.5); });
    let pick = this.random() * weights.reduce((a, b) => a + b, 0); car.next = options[options.length - 1]!;
    for (let i = 0; i < options.length; i++) { pick -= weights[i]!; if (pick <= 0) { car.next = options[i]!; break; } }
  }

  /** Highest speed that still allows slowing to `target` within a distance. */
  private limitForStop(distance: number, target = 0): number { return Math.sqrt(target * target + 2 * BRAKING * 0.7 * Math.max(0, distance)); }

  step(delta: number): void { for (let i = 0; i < this.cars.length; i++) this.moveCar(i, delta); }

  private moveCar(index: number, delta: number): void {
    const { lanes, degree, isBorder } = this.graph, car = this.cars[index]!, lane = lanes[car.lane]!, queue = this.queues[car.lane]!, place = queue.indexOf(index), left = lane.length - car.s, next = car.next < 0 ? null : lanes[car.next]!;
    let wish = lane.limit * car.pace, isHeld = false;
    if (place > 0) wish = Math.min(wish, this.limitForStop(this.cars[queue[place - 1]!]!.s - car.s - CAR_SPACE));
    else if (next) { const tail = this.queues[car.next]!.at(-1); if (tail !== undefined && tail !== index) wish = Math.min(wish, this.limitForStop(left + this.cars[tail]!.s - CAR_SPACE)); }
    if (next && left < 60) { const turn = this.measureTurn(lane, next); if (turn > 0.35) wish = Math.min(wish, this.limitForStop(left, turn > 2.6 ? 1.6 : 5)); }
    // A junction serves one car at a time; a car that waited too long goes anyway, so nothing jams for good.
    if (degree[lane.to]! > 2 && left < CLAIM_DISTANCE + car.speed) {
      const holder = this.holders.get(lane.to);
      if (holder === undefined && place === 0 && left < CLAIM_DISTANCE) this.holders.set(lane.to, index);
      else if (holder !== index && holder !== undefined && car.waited < PATIENCE) { wish = Math.min(wish, this.limitForStop(left - STOP_LINE)); isHeld = true; }
    }
    car.waited = isHeld && car.speed < 0.5 ? car.waited + delta : car.speed > 2 ? 0 : car.waited;
    car.speed = Math.max(0, wish > car.speed ? Math.min(wish, car.speed + ACCELERATION * delta) : Math.max(wish, car.speed - BRAKING * 1.6 * delta)); car.s += car.speed * delta;
    if (car.s > CLEAR_DISTANCE && this.holders.get(lane.from) === index) this.holders.delete(lane.from);
    if (car.s >= lane.length) {
      queue.splice(queue.indexOf(index), 1); if (this.holders.get(lane.from) === index) this.holders.delete(lane.from);
      if (!next || (isBorder[lane.to] && degree[lane.to] === 1)) { if (this.holders.get(lane.to) === index) this.holders.delete(lane.to); if (!this.placeCar(index, true)) this.placeCar(index, false); return; }
      car.s -= lane.length; car.lane = car.next; this.queues[car.lane]!.push(index); this.chooseNext(car, next);
    }
    // The body eases toward its lane, which rounds the corners.
    const goal = locateOnLane(lanes[car.lane]!, car.s, car.swerve), ease = 1 - Math.exp(-delta * 5), px = car.x, py = car.y;
    car.x += (goal.x - car.x) * ease; car.y += (goal.y - car.y) * ease; car.z += (goal.z - car.z) * ease;
    if (Math.hypot(car.x - px, car.y - py) > 0.02 * delta) car.heading += wrapAngle(Math.atan2(car.y - py, car.x - px) - car.heading) * Math.min(1, delta * 8);
  }
}
