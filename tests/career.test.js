import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createDelivery,
  DEMO_JOBS,
  formatEuro,
  getDeliveryProgress,
  readCareerSave,
  settleDelivery,
  writeCareerSave,
} from '../src/game/career.js';

function memoryStorage(initial = {}) {
  const entries = new Map(Object.entries(initial));
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, String(value)),
  };
}

test('career save filters invalid job IDs, de-duplicates completions, and tolerates unavailable storage', () => {
  const storage = memoryStorage({
    'faizan-truck-career-euros': '520',
    'faizan-truck-career-deliveries': '["machine-parts","unknown","machine-parts"]',
  });
  assert.deepEqual(readCareerSave(storage), { balance: 520, deliveredJobs: ['machine-parts'] });
  assert.deepEqual(readCareerSave(null), { balance: 0, deliveredJobs: [] });
  assert.deepEqual(readCareerSave(memoryStorage({ 'faizan-truck-career-deliveries': '{broken' })), { balance: 0, deliveredJobs: [] });
});

test('career save round-trips the balance and delivered contracts', () => {
  const storage = memoryStorage();
  const save = { balance: 1030, deliveredJobs: ['machine-parts', 'chilled-produce'] };
  assert.equal(writeCareerSave(save, storage), true);
  assert.deepEqual(readCareerSave(storage), save);
  assert.equal(writeCareerSave(save, null), false);
});

test('delivery progress is distance-gated, clamped, and rejects unknown loads', () => {
  assert.equal(DEMO_JOBS.length, 3);
  assert.equal(createDelivery('not-a-contract', 0), null);
  const delivery = createDelivery('machine-parts', 4.5);
  assert.equal(delivery.startDistanceKm, 4.5);
  assert.equal(getDeliveryProgress(delivery, 4.5), 0);
  assert.ok(Math.abs(getDeliveryProgress(delivery, 5.1) - 0.5) < 1e-12);
  assert.equal(getDeliveryProgress(delivery, 8), 1);
  assert.equal(getDeliveryProgress(delivery, Number.NaN), 0);
});

test('a completed delivery pays once and formats a local euro reward', () => {
  const delivery = createDelivery('chilled-produce', 2);
  const save = { balance: 100, deliveredJobs: [] };
  assert.equal(settleDelivery(delivery, 3.79, save), null);
  const result = settleDelivery(delivery, 3.8, save);
  assert.deepEqual(result, { reward: 520, save: { balance: 620, deliveredJobs: ['chilled-produce'] } });
  assert.equal(settleDelivery(delivery, 4, result.save), null);
  assert.match(formatEuro(520), /520/);
  assert.match(formatEuro(520), /€/);
});
