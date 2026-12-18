export const AUDIO_MIX_DEFAULTS = Object.freeze({
  master: 0.64,
  engine: 0.52,
  environment: 0.36,
  traffic: 0.16,
  ui: 0.32,
});

const MIX_STORAGE_KEY = 'faizan-truck-audio-mix-v1';
const getBrowserStorage = () => {
  try { return globalThis.localStorage ?? null; } catch { return null; }
};
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const smoothParam = (param, value, context, time = 0.055) => {
  const now = context.currentTime;
  param.cancelScheduledValues(now);
  param.setTargetAtTime(value, now, time);
};

export function sanitizeAudioMix(mix = {}) {
  return Object.fromEntries(Object.keys(AUDIO_MIX_DEFAULTS).map((key) => [
    key,
    clamp(Number.isFinite(Number(mix[key])) ? Number(mix[key]) : AUDIO_MIX_DEFAULTS[key], 0, 1),
  ]));
}

export function readAudioMix(storage) {
  if (!storage) return { ...AUDIO_MIX_DEFAULTS };
  try {
    const parsed = JSON.parse(storage.getItem(MIX_STORAGE_KEY) || '{}');
    return sanitizeAudioMix(parsed);
  } catch {
    return { ...AUDIO_MIX_DEFAULTS };
  }
}

export function writeAudioMix(mix, storage) {
  if (!storage) return false;
  try {
    storage.setItem(MIX_STORAGE_KEY, JSON.stringify(sanitizeAudioMix(mix)));
    return true;
  } catch {
    return false;
  }
}

/** Pure mixer data is exported so RPM/throttle response can be regression-tested. */
export function calculateEngineAudioProfile({ rpm = 700, throttle = 0, speed = 0, engineOn = true, cargoMassKg = 0 } = {}) {
  const normalizedRpm = clamp(Number(rpm) || 0, 0, 2300);
  const load = clamp(Number(cargoMassKg) || 0, 0, 30000);
  const rpm01 = clamp((normalizedRpm - 650) / 1550, 0, 1);
  const demand = clamp(Number(throttle) || 0, 0, 1);
  const load01 = clamp(load / 25000, 0, 1);
  const speed01 = clamp(Math.abs(Number(speed) || 0) / 25, 0, 1);
  return {
    firingHz: clamp(normalizedRpm / 20, 24, 118),
    harmonicHz: clamp(normalizedRpm / 10, 48, 236),
    filterHz: clamp(370 + normalizedRpm * 0.25 + demand * 220, 340, 1250),
    toneGain: engineOn ? 0.18 + rpm01 * 0.10 + demand * 0.11 + load01 * demand * 0.08 : 0,
    mechanicalNoiseGain: engineOn ? 0.018 + rpm01 * 0.026 + demand * 0.035 : 0,
    windGain: speed01 * 0.065,
    tyreGain: speed01 * (0.025 + load01 * 0.018),
  };
}

function createNoiseBuffer(context, seconds = 2) {
  const length = Math.max(1, Math.floor(context.sampleRate * seconds));
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const channel = buffer.getChannelData(0);
  let smooth = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    smooth = smooth * 0.68 + white * 0.32;
    channel[i] = white * 0.48 + smooth * 0.52;
  }
  return buffer;
}

export class TruckAudio {
  constructor({ storage = getBrowserStorage() } = {}) {
    this.storage = storage;
    this.mix = readAudioMix(storage);
    this.context = null;
    this.nodes = null;
    this.disposed = false;
    this.unlocked = false;
    this.lastEngineOn = null;
    this.lastGear = null;
    this.lastIndicatorMode = 'OFF';
    this.lastBrake = 0;
    this.indicatorElapsed = 0;
    this.reverseElapsed = 0;
    this.hornVoices = [];
    this.hornRequested = false;
    this.unlocking = null;
  }

  createGraph() {
    const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioContextClass || this.disposed) return false;
    const context = new AudioContextClass({ latencyHint: 'interactive' });
    const master = context.createGain();
    master.gain.value = this.mix.master;
    master.connect(context.destination);

    const makeBus = (volume) => {
      const bus = context.createGain();
      bus.gain.value = volume;
      bus.connect(master);
      return bus;
    };
    const buses = {
      engine: makeBus(this.mix.engine),
      environment: makeBus(this.mix.environment),
      traffic: makeBus(this.mix.traffic),
      ui: makeBus(this.mix.ui),
    };

    const engineFilter = context.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 520;
    engineFilter.Q.value = 0.72;
    engineFilter.connect(buses.engine);
    const engineTone = context.createGain();
    engineTone.gain.value = 0.24;
    engineTone.connect(engineFilter);
    const engineOscillators = [
      { oscillator: context.createOscillator(), gain: 0.58 },
      { oscillator: context.createOscillator(), gain: 0.24 },
      { oscillator: context.createOscillator(), gain: 0.10 },
    ];
    engineOscillators[0].oscillator.type = 'sawtooth';
    engineOscillators[1].oscillator.type = 'triangle';
    engineOscillators[2].oscillator.type = 'sawtooth';
    engineOscillators.forEach(({ oscillator, gain }, index) => {
      const level = context.createGain();
      level.gain.value = gain;
      oscillator.frequency.value = index === 1 ? 70 : index === 2 ? 105 : 35;
      oscillator.connect(level);
      level.connect(engineTone);
      oscillator.start();
    });

    const noiseBuffer = createNoiseBuffer(context, 2);
    const noiseSource = context.createBufferSource();
    noiseSource.buffer = noiseBuffer;
    noiseSource.loop = true;
    noiseSource.start();

    const engineNoiseFilter = context.createBiquadFilter();
    engineNoiseFilter.type = 'bandpass';
    engineNoiseFilter.frequency.value = 430;
    engineNoiseFilter.Q.value = 0.55;
    const engineNoise = context.createGain();
    engineNoise.gain.value = 0;
    noiseSource.connect(engineNoiseFilter);
    engineNoiseFilter.connect(engineNoise);
    engineNoise.connect(buses.engine);

    const windFilter = context.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 720;
    const windGain = context.createGain();
    windGain.gain.value = 0;
    noiseSource.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(buses.environment);

    const tyreFilter = context.createBiquadFilter();
    tyreFilter.type = 'bandpass';
    tyreFilter.frequency.value = 1500;
    tyreFilter.Q.value = 0.5;
    const tyreGain = context.createGain();
    tyreGain.gain.value = 0;
    noiseSource.connect(tyreFilter);
    tyreFilter.connect(tyreGain);
    tyreGain.connect(buses.environment);

    const rainFilter = context.createBiquadFilter();
    rainFilter.type = 'highpass';
    rainFilter.frequency.value = 620;
    const rainGain = context.createGain();
    rainGain.gain.value = 0;
    noiseSource.connect(rainFilter);
    rainFilter.connect(rainGain);
    rainGain.connect(buses.environment);

    const trafficFilter = context.createBiquadFilter();
    trafficFilter.type = 'lowpass';
    trafficFilter.frequency.value = 260;
    const trafficGain = context.createGain();
    trafficGain.gain.value = 0.014;
    noiseSource.connect(trafficFilter);
    trafficFilter.connect(trafficGain);
    trafficGain.connect(buses.traffic);

    this.context = context;
    this.nodes = {
      context,
      master,
      buses,
      engineFilter,
      engineTone,
      engineOscillators,
      engineNoiseFilter,
      engineNoise,
      windFilter,
      windGain,
      tyreFilter,
      tyreGain,
      rainGain,
      trafficGain,
      noiseSource,
    };
    return true;
  }

  async unlock(initialState = {}) {
    if (this.disposed) return false;
    if (!this.nodes && !this.createGraph()) return false;
    if (this.context.state !== 'running') {
      if (!this.unlocking) {
        this.unlocking = this.context.resume().then(() => true).catch(() => false).finally(() => { this.unlocking = null; });
      }
      await this.unlocking;
    }
    this.unlocked = this.context.state === 'running';
    if (this.unlocked && this.lastEngineOn === null && initialState.engineOn !== false) this.playStarter();
    if (this.unlocked && this.hornRequested) this.setHorn(true);
    return this.unlocked;
  }

  suspend() {
    if (this.context?.state === 'running') this.context.suspend().catch(() => {});
  }

  setMix(mix) {
    this.mix = sanitizeAudioMix({ ...this.mix, ...mix });
    writeAudioMix(this.mix, this.storage);
    if (!this.nodes) return;
    const { context, master, buses } = this.nodes;
    smoothParam(master.gain, this.mix.master, context);
    for (const name of Object.keys(buses)) smoothParam(buses[name].gain, this.mix[name], context);
  }

  getMix() {
    return { ...this.mix };
  }

  playTone(frequencies, duration, busName = 'ui', type = 'sine', peak = 0.12) {
    if (!this.nodes || !this.unlocked) return;
    const { context, buses } = this.nodes;
    const now = context.currentTime;
    const voice = context.createGain();
    voice.gain.setValueAtTime(0.0001, now);
    voice.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), now + 0.018);
    voice.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    voice.connect(buses[busName] || buses.ui);
    for (const [index, frequency] of frequencies.entries()) {
      const oscillator = context.createOscillator();
      oscillator.type = type;
      oscillator.frequency.value = frequency;
      oscillator.connect(voice);
      oscillator.start(now);
      oscillator.stop(now + duration + 0.03);
      oscillator.addEventListener('ended', () => oscillator.disconnect(), { once: true });
    }
    window.setTimeout(() => voice.disconnect(), Math.ceil((duration + 0.12) * 1000));
  }

  playNoiseBurst({ duration = 0.22, peak = 0.08, cutoff = 1200 } = {}) {
    if (!this.nodes || !this.unlocked) return;
    const { context, buses } = this.nodes;
    const now = context.currentTime;
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    const envelope = context.createGain();
    source.buffer = createNoiseBuffer(context, duration + 0.12);
    filter.type = 'bandpass';
    filter.frequency.value = cutoff;
    filter.Q.value = 0.55;
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(peak, now + 0.025);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(buses.environment);
    source.start(now);
    source.stop(now + duration + 0.04);
    source.addEventListener('ended', () => {
      source.disconnect();
      filter.disconnect();
      envelope.disconnect();
    }, { once: true });
  }

  playStarter() {
    this.playTone([38, 54], 0.64, 'engine', 'sawtooth', 0.095);
    if (this.nodes) {
      const { context, engineOscillators } = this.nodes;
      const now = context.currentTime;
      const base = engineOscillators[0].oscillator.frequency;
      base.cancelScheduledValues(now);
      base.setValueAtTime(34, now);
      base.linearRampToValueAtTime(48, now + 0.42);
      base.setTargetAtTime(44, now + 0.42, 0.12);
    }
  }

  playShutdown() {
    this.playTone([115, 58], 0.4, 'engine', 'triangle', 0.075);
  }

  playGearShift() {
    this.playNoiseBurst({ duration: 0.12, peak: 0.028, cutoff: 650 });
    this.playTone([520, 370], 0.12, 'engine', 'triangle', 0.025);
  }

  playAirBrake() {
    this.playNoiseBurst({ duration: 0.26, peak: 0.10, cutoff: 1850 });
    this.playTone([640], 0.12, 'environment', 'sine', 0.025);
  }

  playIndicatorTick() {
    this.playTone([1180, 1480], 0.065, 'ui', 'square', 0.025);
  }

  playUiClick() {
    this.playTone([760], 0.045, 'ui', 'sine', 0.022);
  }

  setHorn(pressed) {
    this.hornRequested = Boolean(pressed);
    if (!this.nodes || !this.unlocked) {
      if (this.hornRequested && !this.disposed) this.unlock().catch(() => {});
      return;
    }
    if (pressed && this.hornVoices.length === 0) {
      const { context, buses } = this.nodes;
      const gain = context.createGain();
      gain.gain.value = 0;
      gain.gain.setTargetAtTime(0.24, context.currentTime, 0.035);
      gain.connect(buses.environment);
      const oscillators = [110, 146.8, 220].map((frequency, index) => {
        const oscillator = context.createOscillator();
        oscillator.type = index === 2 ? 'triangle' : 'sawtooth';
        oscillator.frequency.value = frequency;
        const level = context.createGain();
        level.gain.value = index === 2 ? 0.14 : 0.36;
        oscillator.connect(level);
        level.connect(gain);
        oscillator.start();
        return oscillator;
      });
      this.hornVoices = [...oscillators, gain];
    } else if (!pressed && this.hornVoices.length) {
      const [firstOscillator, ...rest] = this.hornVoices;
      const gain = rest.at(-1);
      if (gain?.gain && this.context) gain.gain.setTargetAtTime(0.0001, this.context.currentTime, 0.045);
      firstOscillator?.stop(this.context?.currentTime + 0.18);
      for (const oscillator of rest.slice(0, -1)) oscillator.stop(this.context?.currentTime + 0.18);
      const voices = this.hornVoices;
      this.hornVoices = [];
      window.setTimeout(() => voices.forEach((voice) => voice.disconnect()), 250);
    }
  }

  update({
    engineOn = true,
    rpm = 700,
    throttle = 0,
    brake = 0,
    speed = 0,
    gear = 1,
    gearMode = 'D',
    cargoMassKg = 0,
    indicatorMode = 'OFF',
    weather = 'CLEAR',
    view = 'FOLLOW',
    trafficCount = 0,
  } = {}, delta = 1 / 60) {
    if (!this.nodes || !this.unlocked || this.disposed) return;
    const { context, engineFilter, engineTone, engineOscillators, engineNoiseFilter, engineNoise, windGain, tyreGain, rainGain, trafficGain } = this.nodes;
    const profile = calculateEngineAudioProfile({ rpm, throttle, speed, engineOn, cargoMassKg });
    const now = context.currentTime;
    const inCabin = view === 'COCKPIT';
    smoothParam(engineFilter.frequency, profile.filterHz * (inCabin ? 0.74 : 1), context, 0.045);
    smoothParam(engineTone.gain, profile.toneGain * (inCabin ? 0.84 : 1), context, 0.055);
    smoothParam(engineNoiseFilter.frequency, clamp(profile.filterHz * 0.72, 260, 900), context, 0.08);
    smoothParam(engineNoise.gain, profile.mechanicalNoiseGain * (inCabin ? 0.74 : 1), context, 0.07);
    smoothParam(windGain.gain, profile.windGain * (inCabin ? 0.25 : 1), context, 0.12);
    smoothParam(tyreGain.gain, profile.tyreGain * (inCabin ? 0.45 : 1), context, 0.11);
    smoothParam(rainGain.gain, weather === 'RAIN' ? 0.095 * (inCabin ? 0.44 : 1) : 0.0001, context, 0.22);
    smoothParam(trafficGain.gain, 0.007 + clamp(trafficCount, 0, 12) * 0.0012, context, 0.3);
    engineOscillators[0].oscillator.frequency.setTargetAtTime(profile.firingHz, now, 0.055);
    engineOscillators[1].oscillator.frequency.setTargetAtTime(profile.firingHz * 2.01, now, 0.065);
    engineOscillators[2].oscillator.frequency.setTargetAtTime(profile.harmonicHz, now, 0.075);

    if (this.lastEngineOn !== null && engineOn !== this.lastEngineOn) {
      if (engineOn) this.playStarter();
      else this.playShutdown();
    }
    if (this.lastGear !== null && (gear !== this.lastGear || gearMode !== this.lastGearMode)) this.playGearShift();
    if (indicatorMode !== this.lastIndicatorMode) {
      this.indicatorElapsed = 0;
      this.lastIndicatorMode = indicatorMode;
    }
    if (indicatorMode !== 'OFF') {
      this.indicatorElapsed += delta;
      if (this.indicatorElapsed >= 0.48) {
        this.indicatorElapsed %= 0.48;
        this.playIndicatorTick();
      }
    }
    if (brake > 0.04 && this.lastBrake <= 0.04) this.playNoiseBurst({ duration: 0.13, peak: 0.035, cutoff: 920 });
    if (brake > 0.62 && this.lastBrake <= 0.62) this.playAirBrake();
    this.lastBrake = brake;
    if (gearMode === 'R') {
      this.reverseElapsed += delta;
      if (this.reverseElapsed >= 0.86) {
        this.reverseElapsed %= 0.86;
        this.playTone([880], 0.16, 'ui', 'sine', 0.028);
      }
    } else this.reverseElapsed = 0;
    this.lastEngineOn = engineOn;
    this.lastGear = gear;
    this.lastGearMode = gearMode;
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.setHorn(false);
    const context = this.context;
    this.context = null;
    this.nodes = null;
    this.unlocked = false;
    if (context && context.state !== 'closed') context.close().catch(() => {});
  }
}
