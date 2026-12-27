/**
 * Now Playing visualizer: a mirrored spectrum drawn on canvas.
 * The animation loop only runs while the screen is open, the tab is visible and music plays.
 */
import { engine } from './audio-engine.js';

const BARS = 72; // per side
const MIN_HZ = 40;
const MAX_HZ = 13000;

export class Visualizer {
  #canvas;

  #context;

  #frame = 0;

  #active = false;

  #levels = new Float32Array(BARS);

  #bins = null;

  color = [150, 130, 255];

  constructor(canvas) {
    this.#canvas = canvas;
    this.#context = canvas.getContext('2d');
    engine.on('status', () => this.#wake());
    document.addEventListener('visibilitychange', () => this.#wake());
    new ResizeObserver(() => this.#resize()).observe(canvas);
  }

  start() { this.#active = true; this.#wake(); }

  stop() {
    this.#active = false;
    cancelAnimationFrame(this.#frame);
    this.#frame = 0;
    this.#levels.fill(0);
    this.#canvas.parentElement.style.removeProperty('--beat');
    this.#context.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
  }

  #resize() {
    const ratio = Math.min(1.5, window.devicePixelRatio || 1);
    this.#canvas.width = Math.round(this.#canvas.clientWidth * ratio);
    this.#canvas.height = Math.round(this.#canvas.clientHeight * ratio);
  }

  #wake() {
    if (this.#active && !document.hidden && !this.#frame) this.#frame = requestAnimationFrame(() => this.#loop());
  }

  #loop() {
    this.#frame = 0;
    if (!this.#active || document.hidden) return;
    const energy = this.#update();
    this.#draw();
    if (engine.status === 'playing' || energy > 0.004) this.#frame = requestAnimationFrame(() => this.#loop());
  }

  /** Map FFT bins to logarithmic bands so bass does not swallow half the display. */
  #update() {
    const analyser = engine.status === 'playing' ? engine.getAnalyser() : null;
    if (analyser) {
      this.#bins ??= new Uint8Array(analyser.frequencyBinCount);
      analyser.getByteFrequencyData(this.#bins);
    }
    let energy = 0;
    const hzPerBin = analyser ? analyser.context.sampleRate / analyser.fftSize : 1;
    for (let i = 0; i < BARS; i += 1) {
      let value = 0;
      if (analyser) {
        const low = (MIN_HZ * (MAX_HZ / MIN_HZ) ** (i / BARS)) / hzPerBin;
        const high = (MIN_HZ * (MAX_HZ / MIN_HZ) ** ((i + 1) / BARS)) / hzPerBin;
        if (high - low < 1) {
          const at = Math.floor(low);
          const mix = low - at;
          value = this.#bins[at] * (1 - mix) + this.#bins[at + 1] * mix;
        } else {
          for (let bin = Math.floor(low); bin <= high; bin += 1) value = Math.max(value, this.#bins[bin] ?? 0);
        }
        value = (value / 255) ** 1.7;
      }
      this.#levels[i] += (value - this.#levels[i]) * (value > this.#levels[i] ? 0.5 : 0.12);
      energy = Math.max(energy, this.#levels[i]);
    }
    // Bass drives the glow behind the artwork. See motion.css.
    let bass = 0;
    for (let i = 0; i < 14; i += 1) bass += this.#levels[i] / 14;
    this.#canvas.parentElement.style.setProperty('--beat', bass.toFixed(3));
    return energy;
  }

  #draw() {
    const { width, height } = this.#canvas;
    const context = this.#context;
    context.clearRect(0, 0, width, height);
    const step = width / (BARS * 2);
    const barWidth = Math.max(2, step * 0.5);
    const [r, g, b] = this.color.map((value) => Math.round(value + (255 - value) * 0.35));
    const gradient = context.createLinearGradient(0, height, 0, 0);
    gradient.addColorStop(0, `rgba(${r},${g},${b},.75)`);
    gradient.addColorStop(1, `rgba(${r},${g},${b},.12)`);
    context.fillStyle = gradient;
    context.beginPath();
    for (let i = 0; i < BARS; i += 1) {
      const h = Math.max(2, this.#levels[i] * height * (1 - (i / BARS) * 0.25));
      context.roundRect(width / 2 + i * step + (step - barWidth) / 2, height - h, barWidth, h, [barWidth / 2, barWidth / 2, 0, 0]);
      context.roundRect(width / 2 - (i + 1) * step + (step - barWidth) / 2, height - h, barWidth, h, [barWidth / 2, barWidth / 2, 0, 0]);
    }
    context.fill();
  }
}
