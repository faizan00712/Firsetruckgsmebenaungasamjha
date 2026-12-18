import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUDIO_MIX_DEFAULTS,
  calculateEngineAudioProfile,
  readAudioMix,
  sanitizeAudioMix,
  writeAudioMix,
} from '../src/game/audio.js';

test('audio mixer clamps persisted channel levels and handles unavailable storage', () => {
  assert.deepEqual(sanitizeAudioMix({ master: 1.4, engine: -1, ui: 'bad' }), {
    master: 1,
    engine: 0,
    environment: AUDIO_MIX_DEFAULTS.environment,
    traffic: AUDIO_MIX_DEFAULTS.traffic,
    ui: AUDIO_MIX_DEFAULTS.ui,
  });
  assert.deepEqual(readAudioMix(null), { ...AUDIO_MIX_DEFAULTS });
  const values = new Map();
  const storage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
  assert.equal(writeAudioMix({ ...AUDIO_MIX_DEFAULTS, engine: 0.23 }, storage), true);
  assert.equal(readAudioMix(storage).engine, 0.23);
});

test('engine sound pitch and load response follow RPM, throttle, cargo and ignition', () => {
  const idle = calculateEngineAudioProfile({ rpm: 700, throttle: 0, speed: 0 });
  const loadedPull = calculateEngineAudioProfile({ rpm: 1900, throttle: 1, speed: 12, cargoMassKg: 12500 });
  const shutDown = calculateEngineAudioProfile({ rpm: 0, throttle: 1, engineOn: false });
  assert.ok(loadedPull.firingHz > idle.firingHz);
  assert.ok(loadedPull.toneGain > idle.toneGain);
  assert.ok(loadedPull.mechanicalNoiseGain > idle.mechanicalNoiseGain);
  assert.equal(shutDown.toneGain, 0);
  assert.equal(shutDown.mechanicalNoiseGain, 0);
  assert.ok(loadedPull.windGain > idle.windGain);
});
