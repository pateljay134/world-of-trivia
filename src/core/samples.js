// Fact-free sample cards for topics that have no verified questions yet, so a whole game can be played as a preview.
// Every sample says it is a sample; none states a fact.

export const SAMPLE_PREFIX = 'sample-';

export function isSample(id) {
  return typeof id === 'string' && id.indexOf(SAMPLE_PREFIX) === 0;
}

export function samplePack(cat, perTier = 6) {
  const out = [];
  for (let tier = 1; tier <= 5; tier++) {
    for (let n = 1; n <= perTier; n++) {
      const tag = `${cat.code}-${tier}-${n}`;
      out.push({
        id: `${SAMPLE_PREFIX}${tag}`,
        tier,
        format: 'qa',
        q: `Sample card ${n} for ${cat.name}, difficulty ${tier} of 5. Verified questions for this topic are on their way.`,
        a: `Sample answer ${tag}`,
        alt: [],
        hint: 'Sample hint: real hints are checked like answers.',
        note: 'This is a sample card, not a real question.',
        subjects: [`sample:${tag}`],
        added: '2026-01-01',
      });
    }
  }
  return out;
}
