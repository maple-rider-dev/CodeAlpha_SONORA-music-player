/**
 * The waveform seek bar.
 *
 * Peaks come from the real audio: the file is decoded once at 8 kHz (about a tenth of the
 * memory of a full decode), reduced to 200 values and cached in IndexedDB.
 */
import { library } from './library.js';
import { storage } from './storage.js';
import { clamp, formatTime } from './utils.js';

const PEAK_COUNT = 200;
const MAX_DECODE_BYTES = 80 * 1024 * 1024;
const MAX_DECODE_SECONDS = 20 * 60;

async function computePeaks(blob) {
  const context = new OfflineAudioContext(1, 1, 8000);
  const buffer = await context.decodeAudioData(await blob.arrayBuffer());
  const data = buffer.getChannelData(0);
  const size = data.length / PEAK_COUNT;
  const peaks = new Float32Array(PEAK_COUNT);
  let max = 0.0001;
  for (let i = 0; i < PEAK_COUNT; i += 1) {
    const end = Math.min(data.length, Math.floor((i + 1) * size));
    let sum = 0;
    let count = 0;
    for (let j = Math.floor(i * size); j < end; j += 4) { sum += data[j] * data[j]; count += 1; }
    peaks[i] = Math.sqrt(sum / Math.max(1, count));
    max = Math.max(max, peaks[i]);
  }
  return Uint8Array.from(peaks, (value) => Math.round((value / max) ** 0.8 * 255));
}

/** Peaks for a track, or null when it is too large, unavailable or undecodable. */
export async function getPeaks(track) {
  const cached = await storage.get('peaks', track.id);
  if (cached) return cached;
  if (track.fileSize > MAX_DECODE_BYTES || track.duration > MAX_DECODE_SECONDS) return null;
  const audio = await library.getAudio(track.id);
  if (!audio) return null;
  const peaks = await computePeaks(audio);
  if (library.get(track.id)) await storage.put('peaks', peaks, track.id);
  return peaks;
}

export class WaveformSeek {
  #canvas = document.createElement('canvas');

  #peaks = null;

  #position = 0;

  #duration = 0;

  #hover = null;

  #dragging = false;

  #grow = 1;

  #frame = 0;

  /** @param {HTMLElement} root  @param {{ onSeek: (seconds: number) => void, barWidth?: number, gap?: number }} options */
  constructor(root, { onSeek, barWidth = 2, gap = 2 }) {
    this.root = root;
    this.onSeek = onSeek;
    this.barWidth = barWidth;
    this.gap = gap;
    root.append(this.#canvas);
    root.setAttribute('role', 'slider');
    root.setAttribute('aria-label', 'Seek');
    root.setAttribute('aria-valuemin', '0');
    root.tabIndex = 0;
    this.#bind();
    new ResizeObserver(() => this.#schedule()).observe(root);
  }

  setPeaks(peaks) {
    this.#peaks = peaks;
    const animate = peaks && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.#grow = animate ? 0 : 1;
    this.#schedule();
  }

  setTime(position, duration) {
    this.#duration = duration;
    if (!this.#dragging) this.#position = position;
    this.root.setAttribute('aria-valuemax', String(Math.round(duration)));
    this.root.setAttribute('aria-valuenow', String(Math.round(this.#position)));
    this.root.setAttribute('aria-valuetext', `${formatTime(this.#position)} of ${formatTime(duration)}`);
    this.#schedule();
  }

  #timeAt(event) {
    const box = this.root.getBoundingClientRect();
    return clamp((event.clientX - box.left) / box.width, 0, 1) * this.#duration;
  }

  #bind() {
    const { root } = this;
    root.addEventListener('pointerdown', (event) => {
      if (!this.#duration || event.button) return;
      this.#dragging = true;
      root.setPointerCapture(event.pointerId);
      this.#position = this.#timeAt(event);
      this.#schedule();
    });
    root.addEventListener('pointermove', (event) => {
      if (!this.#duration) return;
      this.#hover = this.#timeAt(event);
      if (this.#dragging) this.#position = this.#hover;
      root.style.setProperty('--hover', `${(this.#hover / this.#duration) * 100}%`);
      root.dataset.time = formatTime(this.#hover);
      this.#schedule();
    });
    const release = (commit) => () => {
      if (!this.#dragging) return;
      this.#dragging = false;
      if (commit) this.onSeek(this.#position);
    };
    root.addEventListener('pointerup', release(true));
    root.addEventListener('pointercancel', release(false));
    root.addEventListener('pointerleave', () => {
      this.#hover = null;
      delete root.dataset.time;
      this.#schedule();
    });
    root.addEventListener('keydown', (event) => {
      const target = {
        ArrowLeft: this.#position - 5, ArrowRight: this.#position + 5, PageDown: this.#position - 15,
        PageUp: this.#position + 15, Home: 0, End: this.#duration,
      }[event.key];
      if (target === undefined || !this.#duration) return;
      event.preventDefault();
      event.stopPropagation();
      this.onSeek(clamp(target, 0, this.#duration));
    });
  }

  #schedule() {
    if (!this.#frame) this.#frame = requestAnimationFrame(() => { this.#frame = 0; this.#draw(); });
  }

  #draw() {
    const { clientWidth: width, clientHeight: height } = this.root;
    if (!width || !height) return;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const canvas = this.#canvas;
    if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
    }
    const context = canvas.getContext('2d');
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const style = getComputedStyle(this.root);
    const colors = {
      played: style.getPropertyValue('--wave-played'), rest: style.getPropertyValue('--wave-rest'), hover: style.getPropertyValue('--wave-hover'),
    };
    const played = this.#duration ? (this.#position / this.#duration) * width : 0;
    const hover = this.#hover !== null && this.#duration ? (this.#hover / this.#duration) * width : 0;
    const paint = (x, w, h) => {
      const y = (height - h) / 2;
      const block = (from, to, color) => {
        if (to <= from) return;
        context.fillStyle = color;
        context.fillRect(from, y, to - from, h);
      };
      const end = x + w;
      const edge = clamp(played, x, end);
      context.save();
      context.beginPath();
      context.roundRect(x, y, w, h, w > 12 ? 2 : w / 2);
      context.clip();
      block(x, edge, colors.played);
      const hoverEdge = clamp(hover, edge, end);
      block(edge, hoverEdge, colors.hover);
      block(hoverEdge, end, colors.rest);
      context.restore();
    };

    if (!this.#peaks || height < 8) {
      paint(0, width, 3);
      return;
    }
    if (this.#grow < 1) { this.#grow = Math.min(1, this.#grow + 0.06); this.#schedule(); }
    const ease = 1 - (1 - this.#grow) ** 3;
    const step = this.barWidth + this.gap;
    const count = Math.floor((width + this.gap) / step);
    for (let i = 0; i < count; i += 1) {
      const from = Math.floor((i / count) * this.#peaks.length);
      const to = Math.max(from + 1, Math.floor(((i + 1) / count) * this.#peaks.length));
      let peak = 0;
      for (let j = from; j < to; j += 1) peak = Math.max(peak, this.#peaks[j]);
      paint(i * step, this.barWidth, Math.max(3, (peak / 255) * height * ease));
    }
  }
}
