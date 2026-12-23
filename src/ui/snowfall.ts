/** Light square flakes on a 2D overlay, so they stay crisp at any map zoom. */
export class Snowfall {
  private readonly context: CanvasRenderingContext2D;
  private flakes: { x: number; y: number; size: number; speed: number; sway: number }[] = [];
  isOn = true;

  constructor(private readonly canvas: HTMLCanvasElement) { this.context = canvas.getContext("2d")!; }

  resize(width: number, height: number): void {
    this.canvas.width = width; this.canvas.height = height;
    this.flakes = Array.from({ length: Math.round((width * height) / 9000) }, () => ({ x: Math.random() * width, y: Math.random() * height, size: Math.random() < 0.75 ? 2 : 3, speed: 18 + Math.random() * 34, sway: Math.random() * 6.28 }));
  }

  draw(delta: number, seconds: number): void {
    const { width, height } = this.canvas; this.context.clearRect(0, 0, width, height);
    if (!this.isOn) return;
    this.context.fillStyle = "rgba(235,242,255,.6)";
    for (const f of this.flakes) {
      f.y += f.speed * delta; f.x += Math.sin(seconds * 0.7 + f.sway) * 9 * delta;
      if (f.y > height) { f.y = -4; f.x = Math.random() * width; }
      this.context.fillRect(Math.round(f.x), Math.round(f.y), f.size, f.size);
    }
  }
}
