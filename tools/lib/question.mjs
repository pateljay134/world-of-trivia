// Question record helpers shared by the bank tools. A question is live (shipped to players) only when its
// verification passed and its text still matches the hash taken at verification time.

import { createHash } from 'node:crypto';

export const FORMATS = ['qa', 'emoji', 'quote', 'translate', 'plot', 'mcq'];
export const TIERS = [1, 2, 3, 4, 5];

// The fields a verifier signed off on. Editing any of them by hand breaks the hash and holds the question back.
export function verifyHash(q) {
  const signed = [q.cat, q.tier, q.format, q.q, q.a, q.alt || [], q.options || [], q.hint || '', q.note || ''];
  return createHash('sha256').update(JSON.stringify(signed)).digest('hex').slice(0, 16);
}

export function isLive(q) {
  return Boolean(q && !q.retired && q.verify && q.verify.status === 'verified' && q.verify.hash === verifyHash(q));
}

// The lean copy players download: no sources, quotes or verification details.
export function packQuestion(q) {
  const out = {
    id: q.id,
    tier: q.tier,
    format: q.format,
    q: q.q,
    a: q.a,
    alt: q.alt || [],
    hint: q.hint || '',
    note: q.note || '',
    subjects: q.subjects || [],
    added: q.added,
  };
  if (q.options && q.options.length) out.options = q.options;
  if (q.time && q.time.asOf) out.asOf = q.time.asOf;
  if (q.time && q.time.recheckBy) out.recheckBy = q.time.recheckBy;
  const src = (q.facts || []).find((f) => f.field === 'a' && f.url);
  if (src) out.src = src.url;
  return out;
}
