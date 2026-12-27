/**
 * Demo content.
 *
 * SONORA ships no recordings. These twelve short pieces are original and are synthesised
 * on demand with OfflineAudioContext, bar by bar, then encoded to WAV. They pass through the same
 * playback, export and playlist code as imported files.
 */
import { seededRandom } from './utils.js';

const SAMPLE_RATE = 32000;
const TAIL_SECONDS = 3;

/**
 * chords: MIDI notes per bar, cycled. form: one letter per bar.
 *  i = pad only, a = + melody, b = + bass and drums, k = break, o = outro
 */
const ALBUMS = [
  {
    slug: 'night-ferry', album: 'Night Ferry', artist: 'Halden Row', genre: 'Ambient', style: 'drift',
    tracks: [
      { title: 'Harbour Lights', bpm: 72, seed: 11, form: 'iiaabbbbkkbbbboo', chords: [[50, 57, 62, 65], [46, 53, 58, 62], [53, 57, 60, 65], [48, 55, 60, 64]] },
      { title: 'Slack Water', bpm: 64, seed: 23, form: 'iiaaaabbbbkkbboo', chords: [[45, 52, 57, 60], [41, 48, 57, 60], [48, 55, 59, 64], [43, 50, 55, 59]] },
      { title: 'Last Crossing', bpm: 76, seed: 37, form: 'iiaabbbbbbkkbbbboo', chords: [[52, 59, 62, 67], [48, 55, 59, 64], [43, 50, 59, 62], [50, 57, 62, 66]] },
    ],
  },
  {
    slug: 'salt-flats', album: 'Salt Flats', artist: 'Ines Corvo', genre: 'Downtempo', style: 'pluck',
    tracks: [
      { title: 'Mirage Season', bpm: 96, seed: 41, form: 'iiaabbbbbbkkbbbbbbaaoo', chords: [[50, 57, 60, 65], [55, 58, 62, 65], [48, 55, 58, 64], [53, 57, 60, 64]] },
      { title: 'Heat Index', bpm: 104, seed: 59, form: 'iiaabbbbbbbbkkkkbbbbbbbboo', chords: [[52, 55, 59, 64], [52, 57, 60, 64], [50, 57, 60, 66], [47, 54, 59, 62]] },
      { title: 'White Ground', bpm: 88, seed: 67, form: 'iiaaaabbbbkkbbbbaaoo', chords: [[45, 52, 55, 60], [50, 53, 57, 60], [43, 50, 53, 59], [48, 52, 55, 59]] },
    ],
  },
  {
    slug: 'totality', album: 'Totality', artist: 'Umbra Unit', genre: 'Electronic', style: 'pulse',
    tracks: [
      { title: 'First Contact', bpm: 112, seed: 71, form: 'iiaaaabbbbbbbbkkkkbbbbbbbbaaoo', chords: [[45, 52, 57, 60], [45, 52, 57, 60], [41, 48, 53, 57], [43, 50, 55, 59]] },
      { title: 'Corona', bpm: 118, seed: 83, form: 'iiiiaaaabbbbbbbbkkkkbbbbbbbboo', chords: [[42, 49, 54, 57], [38, 45, 54, 57], [45, 52, 57, 61], [40, 47, 52, 56]] },
      { title: 'Third Contact', bpm: 108, seed: 97, form: 'iiaaaabbbbbbkkbbbbbbbbaaoo', chords: [[48, 55, 60, 63], [44, 51, 60, 63], [51, 55, 58, 63], [46, 53, 58, 62]] },
    ],
  },
  {
    slug: 'rain-on-glass', album: 'Rain on Glass', artist: 'Kessler Park', genre: 'Lo-fi', style: 'keys',
    tracks: [
      { title: 'Window Seat', bpm: 78, seed: 103, form: 'iiaabbbbbbkkbbbboo', chords: [[50, 57, 60, 64], [43, 53, 59, 64], [48, 55, 59, 64], [45, 55, 60, 64]] },
      { title: 'Crosswalk', bpm: 84, seed: 127, form: 'iiaabbbbbbbbkkbbbboo', chords: [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60], [48, 52, 55, 59]] },
      { title: 'Late Kettle', bpm: 74, seed: 139, form: 'iiaabbbbkkbbbbaaoo', chords: [[46, 53, 57, 62], [45, 52, 55, 60], [43, 50, 53, 58], [48, 53, 58, 62]] },
    ],
  },
];

const SPECS = new Map();

export const DEMO_TRACKS = ALBUMS.flatMap(({ slug, album, artist, genre, style, tracks }) => tracks.map((spec, index) => {
  const id = `demo-${slug}-${index + 1}`;
  const duration = spec.form.length * 4 * (60 / spec.bpm) + TAIL_SECONDS;
  SPECS.set(id, { ...spec, style, duration });
  return {
    id, title: spec.title, artist, album, albumArtist: artist, genre, duration,
    trackNo: index + 1, discNo: null, year: 2026, format: 'WAV', sampleRate: SAMPLE_RATE,
    fileName: `${artist} - ${spec.title}.wav`, mimeType: 'audio/wav',
    fileSize: 44 + Math.ceil(duration * SAMPLE_RATE) * 4,
    artId: `demo:${slug}`, fingerprint: `demo:${slug}:${index + 1}`, source: 'demo', available: true,
  };
}));

export const DEMO_PLAYLISTS = [
  { id: 'blue-hour', name: 'Blue Hour', description: 'Slow pads and long reverb for the end of the day.', tracks: ['night-ferry-1', 'rain-on-glass-3', 'night-ferry-2', 'salt-flats-3', 'night-ferry-3'] },
  { id: 'deep-focus', name: 'Deep Focus', description: 'Steady pulses that stay out of the way.', tracks: ['totality-1', 'salt-flats-2', 'totality-3', 'rain-on-glass-2', 'totality-2'] },
  { id: 'slow-morning', name: 'Slow Morning', description: 'Warm keys and plucked strings.', tracks: ['rain-on-glass-1', 'salt-flats-1', 'rain-on-glass-3', 'salt-flats-3'] },
].map((list) => ({ ...list, tracks: list.tracks.map((slug) => `demo-${slug}`) }));

/* ---------------------------------------------------------------- Synthesis */

const frequency = (midi) => 440 * 2 ** ((midi - 69) / 12);

/** Buffers shared by every bar of a track: a reverb impulse and a second of noise. */
function createBuffers(random) {
  const impulse = new AudioBuffer({ numberOfChannels: 2, length: SAMPLE_RATE * 2.4, sampleRate: SAMPLE_RATE });
  for (let channel = 0; channel < 2; channel += 1) {
    const data = impulse.getChannelData(channel);
    for (let i = 0; i < data.length; i += 1) data[i] = (random() * 2 - 1) * (1 - i / data.length) ** 3.2;
  }
  const noise = new AudioBuffer({ length: SAMPLE_RATE, sampleRate: SAMPLE_RATE });
  const noiseData = noise.getChannelData(0);
  for (let i = 0; i < noiseData.length; i += 1) noiseData[i] = random() * 2 - 1;
  return { impulse, noise };
}

function createStudio(context, { impulse, noise }, random) {
  const master = context.destination;
  const reverb = context.createConvolver();
  reverb.buffer = impulse;
  const wet = context.createGain();
  wet.gain.value = 0.42;
  reverb.connect(wet).connect(master);

  /** Voice output: gain -> pan -> master, with an optional reverb send. */
  const output = (gainNode, { pan = 0, send = 0 }) => {
    const panner = context.createStereoPanner();
    panner.pan.value = pan;
    gainNode.connect(panner).connect(master);
    if (send) {
      const sendGain = context.createGain();
      sendGain.gain.value = send;
      panner.connect(sendGain).connect(reverb);
    }
  };

  const oscillator = (type, freq, start, stop, target, detune = 0) => {
    const osc = context.createOscillator();
    osc.type = type;
    osc.frequency.value = freq;
    osc.detune.value = detune;
    osc.connect(target);
    osc.start(start);
    osc.stop(stop);
    return osc;
  };

  const envelope = (time, attack, level, decay) => {
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(level, time + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + attack + decay);
    return gain;
  };

  return {
    pad(notes, time, length, { level = 0.05, bright = 900, type = 'sawtooth' }) {
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(bright * 0.55, time);
      filter.frequency.linearRampToValueAtTime(bright, time + length * 0.6);
      filter.frequency.linearRampToValueAtTime(bright * 0.6, time + length + 0.8);
      const gain = context.createGain();
      gain.gain.setValueAtTime(0, time);
      gain.gain.linearRampToValueAtTime(level, time + Math.min(0.9, length * 0.35));
      gain.gain.setValueAtTime(level, time + length * 0.8);
      gain.gain.linearRampToValueAtTime(0, time + length + 0.9);
      filter.connect(gain);
      output(gain, { send: 0.7 });
      for (const note of notes) {
        for (const detune of [-7, 6]) oscillator(type, frequency(note), time, time + length + 1, filter, detune);
      }
    },
    pluck(note, time, { level = 0.12, decay = 0.7, pan = 0, bright = 2400, type = 'triangle' }) {
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(bright, time);
      filter.frequency.exponentialRampToValueAtTime(320, time + decay);
      const gain = envelope(time, 0.004, level, decay);
      filter.connect(gain);
      output(gain, { pan, send: 0.45 });
      oscillator(type, frequency(note), time, time + decay + 0.05, filter);
      oscillator('sine', frequency(note + 12), time, time + decay + 0.05, filter, 3);
    },
    /** Two-operator FM electric piano. */
    key(note, time, { level = 0.09, decay = 1.6, pan = 0 }) {
      const gain = envelope(time, 0.006, level, decay);
      output(gain, { pan, send: 0.3 });
      const carrier = oscillator('sine', frequency(note), time, time + decay + 0.05, gain);
      const depth = envelope(time, 0.002, frequency(note) * 1.3, decay * 0.35);
      oscillator('sine', frequency(note) * 2, time, time + decay + 0.05, depth);
      depth.connect(carrier.frequency);
    },
    bass(note, time, length, level = 0.2) {
      const gain = envelope(time, 0.012, level, length);
      output(gain, {});
      oscillator('sine', frequency(note), time, time + length + 0.05, gain);
      const edge = context.createGain();
      edge.gain.value = 0.22;
      edge.connect(gain);
      oscillator('triangle', frequency(note + 12), time, time + length + 0.05, edge);
    },
    kick(time, level = 0.42) {
      const gain = envelope(time, 0.002, level, 0.26);
      output(gain, {});
      const osc = oscillator('sine', 120, time, time + 0.3, gain);
      osc.frequency.setValueAtTime(128, time);
      osc.frequency.exponentialRampToValueAtTime(44, time + 0.12);
    },
    hit(time, { level = 0.1, decay = 0.12, tone = 1800, pan = 0, send = 0.12, type = 'bandpass' }) {
      const source = context.createBufferSource();
      source.buffer = noise;
      const filter = context.createBiquadFilter();
      filter.type = type;
      filter.frequency.value = tone;
      const gain = envelope(time, 0.001, level, decay);
      source.connect(filter).connect(gain);
      output(gain, { pan, send });
      source.start(time, random() * 0.6, decay + 0.05);
    },
  };
}

/** A short motif, reused all the way through, is what makes a piece read as a tune. */
function composeMotif(spec, random) {
  const steps = spec.style === 'pulse' ? 16 : 8;
  return Array.from({ length: steps }, (_, i) => ({
    on: spec.style === 'pulse' || i % 4 === 0 || random() > (spec.style === 'drift' ? 0.6 : 0.36),
    degree: Math.floor(random() * 4),
    octave: random() > 0.72 ? 24 : 12,
  }));
}

/** Schedule one bar of the arrangement, starting at time zero. */
function playBar(studio, spec, motif, index, random) {
  const beat = 60 / spec.bpm;
  const bar = beat * 4;
  const steps = motif.length;
  const start = 0;
  const section = spec.form[index];
  const chord = spec.chords[index % spec.chords.length];
  const full = section === 'b';
  const melodic = section === 'a' || full || section === 'k';

  if (spec.style === 'keys') {
    studio.pad(chord, start, bar, { level: 0.014, bright: 700 });
    chord.forEach((note, i) => studio.key(note + 12, start + i * 0.018, { level: 0.075, decay: 2.2, pan: (i - 1.5) * 0.2 }));
    if (full) chord.slice(1).forEach((note) => studio.key(note + 12, start + beat * 2.5, { level: 0.045, decay: 1.1 }));
  } else {
    const bright = { drift: 1000, pluck: 760, pulse: 1300 }[spec.style] * (full ? 1.35 : 1);
    studio.pad(chord, start, bar, { level: spec.style === 'pulse' ? 0.024 : 0.032, bright });
  }

  if (melodic) {
    const stepLength = bar / steps;
    motif.forEach((step, i) => {
      if (!step.on || (section === 'k' && i % 2)) return;
      const time = Math.max(0, i * stepLength + (random() - 0.5) * 0.008);
      const note = chord[step.degree] + step.octave;
      const pan = Math.sin(i * 1.7) * 0.45;
      const level = (section === 'k' ? 0.6 : 1) * (0.8 + random() * 0.35);
      if (spec.style === 'keys') studio.key(note + 12, time, { level: 0.055 * level, decay: 1.2, pan });
      else if (spec.style === 'drift') studio.pluck(note + 12, time, { level: 0.1 * level, decay: 1.9, pan, type: 'sine' });
      else if (spec.style === 'pluck') studio.pluck(note, time, { level: 0.15 * level, decay: 0.75, pan });
      else studio.pluck(note, time, { level: 0.075 * level, decay: 0.24, pan, bright: full ? 3400 : 1500, type: 'sawtooth' });
    });
  }

  if (!full) return;
  const root = chord[0] - (chord[0] > 47 ? 24 : 12);
  if (spec.style === 'pulse') {
    for (let b = 0; b < 4; b += 1) {
      studio.kick(start + b * beat, 0.44);
      studio.bass(root, start + (b + 0.5) * beat, beat * 0.45, 0.24);
      studio.hit(start + (b + 0.5) * beat, { level: 0.05, decay: 0.06, tone: 7000, type: 'highpass', pan: 0.2 });
    }
    [1, 3].forEach((b) => studio.hit(start + b * beat, { level: 0.15, decay: 0.16, tone: 1700, send: 0.3 }));
  } else if (spec.style === 'drift') {
    studio.bass(root, start, bar * 0.9, 0.2);
    studio.kick(start, 0.24);
    studio.hit(start + beat * 2, { level: 0.05, decay: 0.3, tone: 2600, send: 0.6 });
  } else {
    const swing = beat * 0.07;
    studio.bass(root, start, beat * 1.4, 0.23);
    studio.bass(root + (index % 2 ? 7 : 0), start + beat * 2.5, beat * 1.2, 0.19);
    studio.kick(start, 0.4);
    studio.kick(start + beat * 2.5 + swing, 0.32);
    [1, 3].forEach((b) => studio.hit(start + b * beat, { level: 0.14, decay: 0.15, tone: 1500 }));
    for (let e = 0; e < 8; e += 1) {
      studio.hit(start + e * beat * 0.5 + (e % 2 ? swing : 0), { level: e % 2 ? 0.026 : 0.042, decay: 0.045, tone: 7500, type: 'highpass', pan: 0.25 });
    }
  }
}

function encodeWav(channels) {
  const frames = channels[0].length;
  let peak = 0.001;
  for (const data of channels) for (let i = 0; i < frames; i += 1) peak = Math.max(peak, Math.abs(data[i]));
  const scale = (0.86 / peak) * 32767;

  const view = new DataView(new ArrayBuffer(44 + frames * 4));
  const text = (offset, value) => [...value].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + frames * 4, true); text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 2, true);
  view.setUint32(24, SAMPLE_RATE, true); view.setUint32(28, SAMPLE_RATE * 4, true);
  view.setUint16(32, 4, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, frames * 4, true);

  const samples = new Int16Array(view.buffer, 44);
  for (let i = 0; i < frames; i += 1) {
    samples[i * 2] = channels[0][i] * scale;
    samples[i * 2 + 1] = channels[1][i] * scale;
  }
  return new Blob([view.buffer], { type: 'audio/wav' });
}

const PARALLEL_BARS = 4;

/**
 * Render bar by bar and mix the results. An offline context processes every node for its whole
 * length, so one context per track means thousands of idle nodes; one per bar is far cheaper.
 */
async function renderTrack(spec) {
  const buffers = createBuffers(seededRandom(spec.seed));
  const motif = composeMotif(spec, seededRandom(spec.seed + 1));
  const bar = 4 * (60 / spec.bpm);
  const frames = Math.ceil(spec.duration * SAMPLE_RATE);
  const mix = [new Float32Array(frames), new Float32Array(frames)];
  const bars = [...spec.form].map((_, index) => index);

  const worker = async () => {
    while (bars.length) {
      const index = bars.shift();
      const random = seededRandom(spec.seed * 1000 + index);
      const context = new OfflineAudioContext(2, Math.ceil((bar + TAIL_SECONDS) * SAMPLE_RATE), SAMPLE_RATE);
      playBar(createStudio(context, buffers, random), spec, motif, index, random);
      const part = await context.startRendering();
      const offset = Math.round(index * bar * SAMPLE_RATE);
      mix.forEach((target, channel) => {
        const source = part.getChannelData(channel);
        const length = Math.min(source.length, frames - offset);
        for (let i = 0; i < length; i += 1) target[offset + i] += source[i];
      });
    }
  };
  await Promise.all(Array.from({ length: PARALLEL_BARS }, worker));
  return encodeWav(mix);
}

const rendered = new Map(); // keep the last few renders; each is roughly 6-8 MB

/** Synthesise a demo track (or return a recent render). */
export function renderDemo(id) {
  if (!rendered.has(id)) {
    const spec = SPECS.get(id);
    if (!spec) return Promise.resolve(null);
    const job = renderTrack(spec);
    job.catch(() => rendered.delete(id));
    rendered.set(id, job);
    if (rendered.size > 3) rendered.delete(rendered.keys().next().value);
  }
  return rendered.get(id);
}
