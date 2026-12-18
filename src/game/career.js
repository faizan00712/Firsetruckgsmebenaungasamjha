export const DEMO_JOBS = Object.freeze([
  Object.freeze({ id: 'machine-parts', cargo: 'Machine components', detail: 'Palletized spares · 8.2 t', massKg: 8200, reward: 420, distanceKm: 1.2 }),
  Object.freeze({ id: 'chilled-produce', cargo: 'Chilled produce', detail: 'Refrigerated freight · 9.6 t', massKg: 9600, reward: 520, distanceKm: 1.8 }),
  Object.freeze({ id: 'building-supplies', cargo: 'Building supplies', detail: 'Secured industrial load · 12.5 t', massKg: 12500, reward: 610, distanceKm: 2.4 }),
]);

const BALANCE_KEY = 'faizan-truck-career-euros';
const DELIVERIES_KEY = 'faizan-truck-career-deliveries';
const validJobIds = new Set(DEMO_JOBS.map(({ id }) => id));

export function readCareerSave(storage) {
  const emptySave = { balance: 0, deliveredJobs: [] };
  if (!storage) return emptySave;
  try {
    const rawBalance = Number(storage.getItem(BALANCE_KEY));
    const balance = Number.isFinite(rawBalance) ? Math.max(0, rawBalance) : 0;
    const parsed = JSON.parse(storage.getItem(DELIVERIES_KEY) || '[]');
    const deliveredJobs = Array.isArray(parsed)
      ? [...new Set(parsed.filter((id) => validJobIds.has(id)))]
      : [];
    return { balance, deliveredJobs };
  } catch {
    return emptySave;
  }
}

export function writeCareerSave(save, storage) {
  if (!storage) return false;
  try {
    const rawBalance = Number(save?.balance);
    const balance = Number.isFinite(rawBalance) ? Math.max(0, rawBalance) : 0;
    const deliveredJobs = Array.isArray(save?.deliveredJobs)
      ? [...new Set(save.deliveredJobs.filter((id) => validJobIds.has(id)))]
      : [];
    storage.setItem(BALANCE_KEY, String(balance));
    storage.setItem(DELIVERIES_KEY, JSON.stringify(deliveredJobs));
    return true;
  } catch {
    return false;
  }
}

export function createDelivery(jobId, startDistanceKm) {
  const job = DEMO_JOBS.find(({ id }) => id === jobId);
  if (!job) return null;
  const start = Number(startDistanceKm);
  return { ...job, startDistanceKm: Number.isFinite(start) ? start : 0 };
}

export function getDeliveryProgress(delivery, distanceKm) {
  if (!delivery || !(delivery.distanceKm > 0)) return 0;
  const current = Number(distanceKm);
  if (!Number.isFinite(current)) return 0;
  const progress = Math.min(1, Math.max(0, (current - delivery.startDistanceKm) / delivery.distanceKm));
  return progress >= 1 - Number.EPSILON * 8 ? 1 : progress;
}

export function settleDelivery(delivery, distanceKm, save) {
  if (!delivery || !save || !Array.isArray(save.deliveredJobs)
    || getDeliveryProgress(delivery, distanceKm) < 1 || save.deliveredJobs.includes(delivery.id)) return null;
  const reward = Math.max(0, Number(delivery.reward) || 0);
  const balance = Number(save.balance);
  const deliveredJobs = [...new Set([...save.deliveredJobs, delivery.id])];
  return {
    reward,
    save: { balance: (Number.isFinite(balance) ? Math.max(0, balance) : 0) + reward, deliveredJobs },
  };
}

export function formatEuro(amount) {
  return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(amount);
}
