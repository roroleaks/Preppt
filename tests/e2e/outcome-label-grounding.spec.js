/**
 * Regression: outcome labels must be grounded in the source's own wording (vocabulary_drift).
 * A source that mentions only "safety"/"adverse events"/"complications" must NOT be relabelled
 * "safety and tolerability" — that injects the watch-list term "tolerability" absent from sources
 * and blocks export (observed on the live GLP-1-in-MASLD example).
 */
const assert = require('assert');
const { detectOutcomeName } = require('../../lib/evidence-extractor.js');

function run() {
  console.log('--- TEST: Outcome label grounding (vocabulary_drift) ---');
  const cases = [
    ['Serious adverse events were similar between groups.', /adverse events/i, /tolerability/i],
    ['The safety profile was acceptable with no new signals.', /safety/i, /tolerability/i],
    ['Major complications occurred in 3% of patients.', /complications/i, /tolerability/i],
    ['Tolerability was good and safety was comparable.', /tolerability/i, null]
  ];
  for (const [sentence, mustMatch, mustNotMatch] of cases) {
    const label = detectOutcomeName(sentence);
    assert.ok(mustMatch.test(label), `"${sentence}" -> "${label}" should match ${mustMatch}`);
    if (mustNotMatch) assert.ok(!mustNotMatch.test(label), `"${sentence}" -> "${label}" must NOT introduce ${mustNotMatch}`);
  }
  console.log('   ✓ Labels are grounded: safety/adverse events/complications never coin "tolerability".');
  console.log('Passed: Outcome label grounding verified.');
}
try { run(); } catch (e) { console.error(e.message); process.exit(1); }
