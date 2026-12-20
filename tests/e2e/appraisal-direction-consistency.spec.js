/**
 * Regression: appraisal "Reported Outcome" bullets must not assert benefit for a study
 * that reports no favouring outcome (audit D-01 follow-up).
 *
 * A study comparing two sample populations (e.g. "AI embryo scores were significantly higher
 * for embryos from fresh vs vitrified oocytes") is NOT evidence that the intervention is
 * beneficial. Emitting it as a positive "Reported Outcome:" finding both misleads and trips
 * the direction_fidelity check (benefit wording citing a study with no favouring outcome),
 * which blocks export. The generator must instead state it neutrally.
 *
 * Invariant locked here: for every generated deck, any FINDING bullet whose text matches the
 * validator's positive-word set must have at least one cited source record with a
 * 'favours intervention' outcome. And such decks must validate (isValid === true).
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const synthesizeHandler = require('../../api/synthesize.js');
const { validatePresentationOutput } = require('../../lib/validator.js');
const { extractEvidenceRecords } = require('../../lib/evidence-extractor.js');

// Must match lib/validator.js POSITIVE_WORDS_REGEX
const POSITIVE_WORDS = /\b(?:improved|higher|superior|outperformed|benefit|effective|reduced risk|improving)\b/i;

function invoke(handler, body) {
  return new Promise((resolve) => {
    const chunks = [];
    const res = { statusCode: 200, setHeader() {}, end(c) { if (c) chunks.push(Buffer.from(String(c))); resolve(Buffer.concat(chunks)); } };
    handler({ method: 'POST', body }, res);
  });
}

async function runTests() {
  console.log('--- TEST: Appraisal direction consistency (D-01 follow-up) ---');
  const req = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../fixtures/ai-art-15papers.request.json'), 'utf8'));
  const topic = req.topic;

  const fixtures = [
    { name: 'ai-art-3papers.json', papers: JSON.parse(fs.readFileSync(path.resolve(__dirname, '../fixtures/ai-art-3papers.json'), 'utf8')) },
    { name: 'ai-art-fresh-vitrified.json', papers: JSON.parse(fs.readFileSync(path.resolve(__dirname, '../fixtures/ai-art-fresh-vitrified.json'), 'utf8')) }
  ];

  for (const fx of fixtures) {
    const recs = extractEvidenceRecords(fx.papers);
    const favouring = new Set(recs.filter(r => Array.isArray(r.outcomes) && r.outcomes.some(o => o.direction === 'favours intervention')).map(r => r.refNumber));

    for (const slideCount of [8, 10, 12]) {
      const deck = JSON.parse((await invoke(synthesizeHandler, { topic, papers: fx.papers, audience: 'Consultants', density: 'Detailed', slideCount })).toString('utf8'));
      const report = await validatePresentationOutput({ deck, papers: fx.papers, topic, removedPapers: [], slideCount, meta: deck.meta });

      assert.strictEqual(report.isValid, true,
        `[${fx.name} @${slideCount}] expected isValid, got fails: ${report.checks.filter(c => c.status === 'fail').map(c => c.id + ': ' + (c.details || '')).join(' | ')}`);

      (deck.slides || []).forEach((s) => {
        const sources = Array.isArray(s.sources) ? s.sources : [];
        (s.bulletsData || []).forEach((b) => {
          // Mirror the validator's direction_fidelity precondition: it only checks bullets that cite sources.
          if (b && b.isFinding && sources.length > 0 && POSITIVE_WORDS.test(String(b.text))) {
            const hasFavouringSource = sources.some(ref => favouring.has(ref));
            assert.ok(hasFavouringSource,
              `[${fx.name} @${slideCount}] positive finding bullet cites no favouring study: "${String(b.text).slice(0, 90)}" sources=${JSON.stringify(sources)}`);
          }
        });
      });
    }
    console.log(`   ✓ ${fx.name}: all generated decks valid; no positive finding bullet lacks a favouring source.`);
  }
  console.log('Passed: Appraisal direction consistency verified.');
}

runTests().catch(e => { console.error(e.message); process.exit(1); });
