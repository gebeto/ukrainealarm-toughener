/**
 * IntensityMusic: generative game music driven by one number.
 * 0 = cosy lo-fi, rocket far away. 1 = the rocket is here, boss fight. Plain Web Audio, no samples, no dependencies.
 *
 *   const music = new IntensityMusic();
 *   button.onclick = () => music.start();   // browsers need a click first
 *   music.setIntensity(0.8);                // how close the rocket is, call as often as you like
 *   music.land();                           // touchdown: impact, then the fight starts
 *   music.destroy();                        // explosion, then back to calm
 */
const clamp = (v) => Math.min(1, Math.max(0, v));
const ramp = (x, a, b) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);

/** How loud each layer is at a given intensity. This table is the mix: tune it here. */
export const LAYERS = {
  crackle:   (x) => 1 - ramp(x, 0.15, 0.45),
  keys:      (x) => 1 - ramp(x, 0.45, 0.75),
  melody:    (x) => 1 - ramp(x, 0.35, 0.6),
  softDrums: (x) => (0.45 + 0.55 * ramp(x, 0, 0.15)) * (1 - ramp(x, 0.45, 0.65)),
  warmBass:  (x) => (0.5 + 0.5 * ramp(x, 0, 0.15)) * (1 - ramp(x, 0.5, 0.7)),
  arp:       (x) => ramp(x, 0.25, 0.5) * (1 - ramp(x, 0.66, 0.82)),
  hardDrums: (x) => ramp(x, 0.42, 0.68),
  driveBass: (x) => ramp(x, 0.45, 0.7),
  brass:     (x) => ramp(x, 0.58, 0.8),
  lead:      (x) => ramp(x, 0.74, 0.9),
  dread:     (x) => ramp(x, 0.6, 0.85),
  radar:     (x) => 0.35 * ramp(x, 0.1, 0.2) + 0.65 * ramp(x, 0.25, 0.75),
  rocket:    (x) => ramp(x, 0.12, 0.92),
  panic:     (x) => ramp(x, 0.84, 1),
};

const REVERB = { keys: 0.35, melody: 0.5, softDrums: 0.12, arp: 0.25, hardDrums: 0.12, brass: 0.3, lead: 0.45, dread: 0.3, radar: 0.6, rocket: 0.15, panic: 0.4 };

// Eight-bar progressions as [bass note, chord notes]. The mood switches on a bar line.
const HARMONY = {
  calm: [[36, [52, 55, 59, 62]], [33, [55, 57, 60, 64]], [41, [53, 57, 60, 64]], [43, [55, 59, 62, 64]],
         [36, [52, 55, 59, 62]], [40, [52, 55, 59, 62]], [41, [53, 57, 60, 64]], [43, [53, 55, 59, 62]]],
  tense: [[33, [57, 60, 64]], [33, [57, 60, 64]], [29, [57, 60, 65]], [31, [55, 59, 62]],
          [33, [57, 60, 64]], [36, [55, 60, 64]], [29, [57, 60, 65]], [28, [55, 59, 64]]],
  // Diminished chords and semitone clusters over a bass that never resolves.
  boss: [[33, [57, 60, 63]], [33, [57, 58, 64]], [34, [58, 61, 64]], [32, [56, 59, 62, 65]],
         [33, [57, 60, 63]], [39, [57, 63, 64]], [34, [53, 58, 59]], [32, [56, 59, 62, 65]]],
};

// Boss motif: slow, grinding semitones and tritones. One row per bar of [step, note, length].
const BOSS_LEAD = [
  [[0, 69, 3], [3, 69, 3], [6, 63, 10]], // the rocket's call: short, short, long fall
  [[0, 75, 4], [4, 74, 2], [6, 70, 8]],
  [[0, 70, 6], [6, 71, 8]],
  [[0, 77, 3], [3, 76, 3], [6, 74, 3], [9, 71, 5]],
  [[0, 69, 3], [3, 69, 3], [6, 63, 10]],
  [[0, 76, 3], [3, 75, 12]],
  [[0, 77, 4], [4, 76, 4], [8, 75, 4], [12, 74, 4]],
  [[0, 80, 8]],
];

const has = (list, step) => list.includes(step);

export class IntensityMusic {
  /** @param {{context?: BaseAudioContext, output?: AudioNode, intensity?: number, volume?: number, seed?: number}} [options] */
  constructor({ context, output, intensity = 0, volume = 0.8, seed = Date.now() } = {}) {
    this.context = context ?? new AudioContext();
    this.output = output ?? this.context.destination;
    this.target = this.intensity = clamp(intensity);
    this.volume = volume;
    this.glide = 0.6;
    this.playing = false;
    this.muted = new Set();
    /** Called for every sixteenth note with {time, step, bar, mood, bpm, intensity, levels}. */
    this.onStep = null;
    this.seed = seed >>> 0 || 1;
    this.#buildGraph();
  }

  get bpm() { return lerp(74, 140, this.intensity ** 1.15); }

  /** 0..1. The change glides over `glide` seconds; chords follow on the next bar. */
  setIntensity(value, { glide = 0.6 } = {}) {
    this.target = clamp(Number(value) || 0);
    this.glide = Math.max(0.01, glide);
    if (!this.playing) this.intensity = this.target;
  }

  setVolume(value) {
    this.volume = clamp(value);
    if (this.playing) this.master.gain.setTargetAtTime(this.volume, this.context.currentTime, 0.05);
  }

  setMuted(layer, muted) { muted ? this.muted.add(layer) : this.muted.delete(layer); }

  async start() {
    if (this.playing) return;
    this.playing = true;
    await this.context.resume();
    if (!this.playing) return;
    this.#begin(this.context.currentTime + 0.08);
    this.timer = setInterval(() => this.#pump(), 25);
  }

  stop() {
    if (!this.playing) return;
    this.playing = false;
    clearInterval(this.timer);
    const now = this.context.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(0, now, 0.08);
    for (const source of this.sources) source.stop(now + 0.6);
    this.sources = [];
  }

  /** The rocket touches down: everything ducks under the impact, then the fight starts on beat one. */
  land() {
    this.target = this.intensity = 1;
    this.step = this.bar = 0;
    const now = this.context.currentTime + 0.01;
    this.nextTime = Math.max(this.nextTime ?? 0, now + 0.9);
    this.#duck(now, 0.04, 0.8, 0.06);
    this.#boom(now, 1.8, 0.8);
  }

  /** The rocket blows up: a big blast, near silence, then the calm music fades back in. */
  destroy() {
    this.setIntensity(0, { glide: 0.5 });
    const now = this.context.currentTime + 0.01;
    this.#duck(now, 0.02, 1.8, 0.9);
    this.#boom(now, 3.2, 1);
    for (const delay of [0.16, 0.37, 0.7]) this.#boom(now + delay, 1, 0.35);
  }

  #duck(time, level, hold, recover) {
    const { gain } = this.ducker;
    gain.cancelScheduledValues(time);
    gain.setTargetAtTime(level, time, 0.02);
    gain.setTargetAtTime(1, time + hold, recover);
  }

  #boom(time, length, gain) {
    this.#drum(this.fx, time, 150, 27, length, gain);
    this.#hit(this.fx, { time, length: length * 0.8, gain: gain * 0.5, type: 'lowpass', freq: 900 });
    this.#hit(this.fx, { time, length: length * 0.3, gain: gain * 0.4, type: 'bandpass', freq: 2400, q: 0.4 });
  }

  /** Queue a fixed length at once, for an OfflineAudioContext. */
  scheduleAll(seconds) {
    this.playing = true;
    this.#begin(0.02);
    while (this.nextTime < seconds) this.#tick();
  }

  #begin(time) {
    const { gain } = this.master;
    gain.cancelScheduledValues(0);
    gain.setValueAtTime(this.volume, time);
    this.nextTime = time;
    this.step = this.bar = 0;
    this.mood = 'calm';
    this.ducker.gain.cancelScheduledValues(0);
    this.ducker.gain.setValueAtTime(1, time);
    const crackle = this.#loop(this.crackleBuffer, time);
    crackle.connect(this.bus.crackle);
    const roar = this.#loop(this.noise, time);
    roar.connect(this.roarTone);
    this.whistle = this.context.createOscillator();
    this.whistle.type = 'triangle';
    this.whistle.frequency.value = 1500;
    this.whistle.connect(this.whistleGain);
    this.whistle.start(time);
    this.sources = [crackle, roar, this.whistle];
  }

  #loop(buffer, time) {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.start(time);
    return source;
  }

  #pump() {
    const now = this.context.currentTime;
    // Hidden tabs only get one timer a second, so look further ahead there.
    const ahead = globalThis.document?.hidden ? 1.4 : 0.12;
    if (this.nextTime < now) this.nextTime = now + 0.03;
    while (this.nextTime < now + ahead) this.#tick();
  }

  #random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 2 ** 32;
  }

  #buildGraph() {
    const c = this.context;
    this.master = c.createGain();
    this.master.gain.value = 0;
    this.tone = c.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.frequency.value = 2600;
    this.tone.Q.value = 0.4;
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 4;
    comp.attack.value = 0.006;
    comp.release.value = 0.16;
    const clip = c.createWaveShaper();
    clip.curve = this.#curve(1.1);
    this.ducker = c.createGain();
    this.fx = c.createGain();
    this.fx.connect(comp);
    this.tone.connect(this.ducker).connect(comp).connect(clip).connect(this.master).connect(this.output);

    const reverb = c.createConvolver();
    reverb.buffer = this.#impulse(1.8);
    reverb.connect(this.tone);

    this.bus = {};
    for (const name of Object.keys(LAYERS)) {
      const bus = (this.bus[name] = c.createGain());
      bus.gain.value = LAYERS[name](this.intensity);
      bus.connect(this.tone);
      if (REVERB[name]) {
        const send = c.createGain();
        send.gain.value = REVERB[name];
        bus.connect(send).connect(reverb);
      }
    }

    // Rocket engine: rumbling noise that opens up as it gets closer, plus a falling whistle.
    this.roarTone = c.createBiquadFilter();
    this.roarTone.type = 'lowpass';
    this.roarTone.frequency.value = 120;
    this.roarGain = c.createGain();
    this.roarTone.connect(this.roarGain).connect(this.bus.rocket);
    this.whistleGain = c.createGain();
    this.whistleGain.gain.value = 0;
    this.whistleGain.connect(this.bus.rocket);

    this.dirt = c.createWaveShaper();
    this.dirt.curve = this.#curve(5);
    const cab = c.createBiquadFilter();
    cab.type = 'lowpass';
    cab.frequency.value = 1500;
    this.dirt.connect(cab).connect(this.bus.driveBass);

    this.noise = this.#buffer(1, () => Math.random() * 2 - 1);
    this.crackleBuffer = this.#buffer(5, () =>
      (Math.random() * 2 - 1) * (Math.random() < 0.00025 ? 0.35 : 0.006));
  }

  #buffer(seconds, fn) {
    const n = Math.floor(seconds * this.context.sampleRate);
    const buffer = this.context.createBuffer(1, n, this.context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = fn(i / n);
    return buffer;
  }

  #impulse(seconds) {
    const rate = this.context.sampleRate;
    const n = Math.floor(seconds * rate);
    const buffer = this.context.createBuffer(2, n, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3;
    }
    return buffer;
  }

  #curve(drive) {
    return Float32Array.from({ length: 1025 }, (_, i) => Math.tanh((i / 512 - 1) * drive) / Math.tanh(drive) * 0.95);
  }

  /** One enveloped oscillator, optionally filtered. */
  #note(dest, { type = 'sine', midi, time, length, gain, attack = 0.005, detune = 0, cutoff, sweep, bend, slideTo }) {
    const c = this.context;
    const osc = c.createOscillator();
    const env = c.createGain();
    osc.type = type;
    osc.detune.value = detune;
    osc.frequency.setValueAtTime(hz(midi), time);
    if (bend) {
      osc.frequency.setValueAtTime(hz(midi + bend), time);
      osc.frequency.exponentialRampToValueAtTime(hz(midi), time + 0.05);
    }
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(hz(slideTo), time + length);
    env.gain.setValueAtTime(0.0001, time);
    env.gain.linearRampToValueAtTime(gain, time + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, time + Math.max(length, attack + 0.02));
    let head = osc;
    if (cutoff) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = 2;
      f.frequency.setValueAtTime(cutoff, time);
      if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, time + length);
      head = osc.connect(f);
    }
    head.connect(env).connect(dest);
    osc.start(time);
    osc.stop(time + length + 0.05);
  }

  #hit(dest, { time, length, gain, type = 'highpass', freq, q = 0.7 }) {
    const c = this.context;
    const src = c.createBufferSource();
    const f = c.createBiquadFilter();
    const env = c.createGain();
    src.buffer = this.noise;
    src.loop = true;
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    env.gain.setValueAtTime(gain, time);
    env.gain.exponentialRampToValueAtTime(0.0001, time + length);
    src.connect(f).connect(env).connect(dest);
    src.start(time, Math.random() * 0.5);
    src.stop(time + length + 0.02);
  }

  #drum(dest, time, from, to, length, gain) {
    const osc = this.context.createOscillator();
    const env = this.context.createGain();
    osc.frequency.setValueAtTime(from, time);
    osc.frequency.exponentialRampToValueAtTime(to, time + length * 0.4);
    env.gain.setValueAtTime(gain, time);
    env.gain.exponentialRampToValueAtTime(0.0001, time + length);
    osc.connect(env).connect(dest);
    osc.start(time);
    osc.stop(time + length + 0.02);
  }

  /** Two one-bar motifs, reused as A B A B so the tune is recognisable. */
  #composeMelody() {
    const scale = [67, 69, 72, 74, 76, 79, 81, 84];
    const rhythms = [[0, 3, 6, 10], [2, 4, 8, 11], [0, 6, 8, 14], [4, 7, 10], [0, 4, 6, 12]];
    let at = 3 + Math.floor(this.#random() * 3);
    const motif = () => rhythms[Math.floor(this.#random() * rhythms.length)].map((step) => {
      at = Math.min(7, Math.max(0, at + Math.floor(this.#random() * 5) - 2));
      return { step, midi: scale[at] };
    });
    this.motifs = [motif(), motif()];
  }

  #tick() {
    const { step } = this;
    const dur = 60 / this.bpm / 4;
    this.intensity += (this.target - this.intensity) * (1 - Math.exp(-dur / this.glide));
    if (Math.abs(this.target - this.intensity) < 0.002) this.intensity = this.target;
    const x = this.intensity;

    if (step === 0) {
      this.mood = x < 0.4 ? 'calm' : x < 0.68 ? 'tense' : 'boss';
      if (this.bar % 8 === 0 || !this.motifs) this.#composeMelody();
    }
    const swing = step % 2 ? dur * 0.3 * (1 - ramp(x, 0.2, 0.6)) : 0;
    const time = this.nextTime + swing;

    const levels = {};
    for (const name of Object.keys(LAYERS)) {
      levels[name] = this.muted.has(name) ? 0 : LAYERS[name](x);
      this.bus[name].gain.setTargetAtTime(levels[name], this.nextTime, 0.06);
    }
    this.tone.frequency.setTargetAtTime(2600 * (17000 / 2600) ** ramp(x, 0.05, 0.75), this.nextTime, 0.1);

    // Whistle drops from 1500 to 330 Hz on approach and stops once the rocket has landed.
    const near = ramp(x, 0.15, 0.92);
    this.whistle.frequency.setTargetAtTime(1500 * (330 / 1500) ** near, this.nextTime, 0.12);
    this.whistleGain.gain.setTargetAtTime(0.05 * ramp(x, 0.2, 0.6) * (1 - ramp(x, 0.93, 0.98)), this.nextTime, 0.08);
    this.roarTone.frequency.setTargetAtTime(110 * (1500 / 110) ** near, this.nextTime, 0.1);
    this.roarGain.gain.setTargetAtTime((x > 0.95 ? 0.13 : 0.3) * (0.75 + 0.5 * this.#random()), this.nextTime, 0.05);

    this.#play(step, time, dur, x, levels);
    this.onStep?.({ time, step, bar: this.bar, mood: this.mood, bpm: this.bpm, intensity: x, levels });

    this.nextTime += dur;
    this.step = (step + 1) % 16;
    if (this.step === 0) this.bar++;
  }

  #play(step, time, dur, x, on) {
    const { bus } = this;
    const row = this.bar % 8;
    const [root, chord] = HARMONY[this.mood][row];
    const live = (name) => on[name] > 0.01;
    const fill = this.bar % 4 === 3 && step >= 12;
    const boss = this.mood === 'boss';
    // Every eighth bar the band cuts out and leaves only heartbeat, siren and strings.
    const gasp = boss && row === 7 && step >= 8;

    if (live('keys') && has([0, 7, 10], step)) {
      const length = dur * (step === 0 ? 7 : 5);
      chord.forEach((midi, i) => {
        const t = time + i * 0.012;
        const detune = (this.#random() - 0.5) * 14; // worn-tape wobble
        const gain = (step === 0 ? 0.1 : 0.06);
        this.#note(bus.keys, { midi, time: t, length, gain, detune });
        this.#note(bus.keys, { midi: midi + 12, time: t, length: length * 0.4, gain: gain * 0.35, detune, type: 'triangle' });
      });
    }

    if (live('melody') && this.bar % 4 !== 3) {
      const hit = this.motifs[this.bar % 2].find((n) => n.step === step);
      if (hit) {
        // Notes on a beat move to the nearest chord tone.
        const tones = chord.flatMap((n) => [n + 12, n + 24]);
        const midi = step % 4 ? hit.midi : tones.reduce((a, b) => (Math.abs(b - hit.midi) < Math.abs(a - hit.midi) ? b : a));
        this.#note(bus.melody, { midi, time, length: dur * 5, gain: 0.13, type: 'triangle' });
        this.#note(bus.melody, { midi: midi + 12, time, length: dur * 2, gain: 0.035 });
      }
    }

    if (live('softDrums')) {
      if (has([0, 7, 10], step)) this.#drum(bus.softDrums, time, 110, 46, 0.26, step ? 0.36 : 0.55);
      if (has([4, 12], step)) {
        this.#hit(bus.softDrums, { time, length: 0.13, gain: 0.22, type: 'bandpass', freq: 1700 });
        this.#drum(bus.softDrums, time, 210, 160, 0.08, 0.14);
      }
      if (step % 2 === 0 || step === 15) this.#hit(bus.softDrums, { time, length: 0.045, gain: step % 4 ? 0.09 : 0.05, freq: 6500 });
    }

    if (live('warmBass') && has([0, 6, 10], step)) {
      const midi = step === 10 ? root + 7 : root;
      this.#note(bus.warmBass, { midi, time, length: dur * 4.5, gain: 0.34, attack: 0.012 });
      this.#note(bus.warmBass, { midi: midi + 12, time, length: dur * 3, gain: 0.09, type: 'triangle' });
    }

    if (live('arp')) {
      const midi = chord[[0, 1, 2, 1][step % 4]] + (step % 8 > 3 ? 24 : 12);
      this.#note(bus.arp, { midi, time, length: dur * 1.6, gain: 0.06, type: 'square', cutoff: 900 + 3600 * x, sweep: 400 });
    }

    if (live('driveBass') && !gasp && (boss || step % 4 !== 1)) {
      // Boss: relentless sixteenths on one note, jabbing up a semitone.
      const midi = boss ? root + (has([6, 7, 14], step) ? 1 : 0) : root + (step === 14 ? 12 : step === 15 ? 10 : 0);
      this.#note(this.dirt, { midi, time, length: dur * 1.3, gain: 0.26, type: 'sawtooth', cutoff: 500 + 1100 * x, sweep: 160 });
      this.#note(bus.driveBass, { midi, time, length: dur * 1.2, gain: 0.22 });
    }

    if (live('hardDrums') && boss && !gasp) {
      // No backbeat to nod along to: lopsided war drums, a metal clang, rolls that swell.
      if (has(row % 2 ? [0, 3, 6, 9, 12, 14] : [0, 3, 6, 8, 11, 14], step)) {
        this.#drum(bus.hardDrums, time, step ? 130 : 170, step ? 48 : 36, step ? 0.26 : 0.6, step ? 0.6 : 0.9);
        this.#hit(bus.hardDrums, { time, length: 0.09, gain: 0.16, type: 'bandpass', freq: 900 });
      }
      if (step === (row % 2 ? 10 : 4)) {
        for (const midi of [86, 92.4, 97.7]) this.#note(bus.hardDrums, { midi, time, length: 0.5, gain: 0.035, type: 'square', attack: 0.002 });
        this.#hit(bus.hardDrums, { time, length: 0.3, gain: 0.3, type: 'bandpass', freq: 2600, q: 0.6 });
      }
      if (row % 4 === 3) this.#hit(bus.hardDrums, { time, length: 0.1, gain: 0.05 + 0.02 * step, type: 'bandpass', freq: 1900 });
      if (step === 0 && row % 4 === 0) this.#hit(bus.hardDrums, { time, length: 1.8, gain: 0.32, freq: 3200 });
    } else if (live('hardDrums') && !boss) {
      const kicks = x > 0.6 ? [0, 3, 6, 8, 11] : [0, 8, 11];
      if (has(kicks, step) && !fill) this.#drum(bus.hardDrums, time, 190, 44, 0.2, 0.75);
      if (has([4, 12], step) || (fill && x > 0.55)) {
        this.#hit(bus.hardDrums, { time, length: 0.17, gain: 0.42, type: 'bandpass', freq: 2300, q: 0.5 });
        this.#drum(bus.hardDrums, time, 260, 170, 0.11, 0.32);
      }
      if (x > 0.7 || step % 2 === 0) this.#hit(bus.hardDrums, { time, length: 0.04, gain: step % 4 === 2 ? 0.17 : 0.09, freq: 8000 });
      if (step === 0 && this.bar % 4 === 0) this.#hit(bus.hardDrums, { time, length: 1.3, gain: 0.26, freq: 4800 });
    }

    if (live('brass') && boss && !gasp) {
      const low = [root + 12, root + 13, ...chord.map((n) => n - 12)];
      if (has(row % 2 ? [0, 3, 9, 14] : [0, 6, 11], step)) {
        for (const midi of low) this.#note(bus.brass, { midi, time, length: dur * 2.6, gain: 0.075, attack: 0.012, detune: this.#random() * 30 - 15, type: 'sawtooth', cutoff: 2600, sweep: 300 });
      }
      // A swell that grows for half a bar and is cut off.
      if (step === 8 && row % 2) {
        for (const midi of chord) this.#note(bus.brass, { midi, time, length: dur * 8, gain: 0.08, attack: dur * 7.2, type: 'sawtooth', cutoff: 500, sweep: 4200 });
      }
    } else if (live('brass') && !boss && has([0, 3, 6, 10, 12], step)) {
      const length = dur * (step === 0 || step === 6 ? 3 : 1.8);
      for (const midi of [root + 12, ...chord]) {
        for (const detune of [-9, 9]) {
          this.#note(bus.brass, { midi, time, length, gain: 0.05, attack: 0.018, detune, type: 'sawtooth', cutoff: 3200, sweep: 600 });
        }
      }
    }

    const cry = live('lead') && boss && BOSS_LEAD[row].find((n) => n[0] === step);
    if (cry) {
      const [, midi, steps] = cry;
      const length = dur * steps * 1.1;
      for (const detune of [-22, 0, 19]) {
        this.#note(bus.lead, { midi: midi - 12, time, length, gain: 0.08, attack: 0.04, detune, type: 'sawtooth', cutoff: 3400, sweep: 700, bend: -1 });
      }
      this.#note(bus.lead, { midi: midi - 24, time, length, gain: 0.08, attack: 0.03, type: 'square', cutoff: 1300 });
    }

    if (live('radar')) {
      // Lock-on beep: once a bar when far away, then faster and faster.
      const every = x < 0.35 ? 16 : x < 0.5 ? 8 : x < 0.68 ? 4 : x < 0.84 ? 2 : x < 0.95 ? 1 : 4;
      if (step % every === 0 && !gasp) {
        this.#note(bus.radar, { midi: 88, time: this.nextTime, length: every > 4 ? 0.5 : 0.09, gain: 0.1, attack: 0.003 });
        this.#note(bus.radar, { midi: 100, time: this.nextTime, length: 0.05, gain: 0.03, attack: 0.003 });
      }
    }

    // Before the fight the rocket's call is heard far off, on a soft horn.
    if (live('rocket') && !boss && row % 4 === 2 && has([0, 3, 6], step)) {
      const midi = step === 6 ? 52 : 57;
      for (const detune of [-6, 6]) {
        this.#note(bus.rocket, { midi, time, length: dur * (step === 6 ? 10 : 3), gain: 0.14, attack: 0.04, detune, type: 'sawtooth', cutoff: 900, sweep: 250 });
      }
    }

    if (live('dread')) {
      // Heartbeat.
      if (has([0, 3, 8, 11], step)) this.#drum(bus.dread, time, 78, 36, 0.24, step % 8 ? 0.4 : 0.62);
      // Low drone with a tritone inside it.
      if (step === 0) {
        for (const [midi, detune] of [[33, -8], [33, 9], [39, 0]]) {
          this.#note(bus.dread, { midi, time, length: dur * 17, gain: 0.13, attack: dur * 5, detune, type: 'sawtooth', cutoff: 260, sweep: 420 });
        }
      }
      // Siren that seems to rise forever: four octaves climb together, fading in low and out high.
      if (step % 4 === 0) {
        const phase = ((this.bar % 4) * 4 + step / 4) / 16;
        for (let octave = 0; octave < 4; octave++) {
          const gain = 0.085 * Math.sin((Math.PI * (octave + phase)) / 4) ** 2 + 0.0002;
          const midi = 45 + 12 * (octave + phase);
          this.#note(bus.dread, { midi, slideTo: midi + 0.75, time, length: dur * 5, gain, attack: dur * 2, type: 'triangle' });
        }
      }
    }

    if (live('panic')) {
      // Trembling string cluster that climbs a semitone every bar.
      const top = 76 + row;
      for (const midi of [top, top + 1, top + 6]) {
        const gain = (gasp ? 0.02 + 0.003 * (step - 8) : 0.02) * (step % 2 ? 0.7 : 1);
        this.#note(bus.panic, { midi, time, length: dur * 1.4, gain, attack: 0.012, detune: this.#random() * 40 - 20, type: 'sawtooth', cutoff: 5200 });
      }
      // Two-note stabbing figure, a semitone apart.
      if (!gasp) this.#note(bus.panic, { midi: root + 24 + (step % 4 > 1 ? 1 : 0), time, length: dur * 1.1, gain: 0.07, type: 'sawtooth', cutoff: 2600, sweep: 700 });
    }
  }
}
