// Newest-first order for saved games and rosters, by their `updated` stamp (an ISO date string or epoch ms).

function stamp(value) {
  const time = typeof value === 'number' ? value : Date.parse(value);
  return isFinite(time) ? time : -Infinity;
}

// Sort comparator. Records without a usable stamp go last; equal stamps fall back to the id so the order is stable.
export function newestFirst(a, b) {
  const diff = stamp(b.updated) - stamp(a.updated);
  if (diff > 0 || diff < 0) return diff;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}
