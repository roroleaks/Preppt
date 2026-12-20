/**
 * Regression: synthesis must never hard-block on LLM provider configuration.
 *
 * The deterministic engine always builds a grounded, validated deck first. When an LLM provider
 * key is present but the provider fails (invalid key / rate limit / unusable output), the handler
 * must fall back to that deterministic deck and still return HTTP 200 — not 502.
 * (Live evaluation found an invalid OpenAI key hard-blocked the whole workflow.)
 *
 * Runs under the offline runner, which blocks outbound network, so a dummy key reliably makes the
 * LLM call fail and exercises the fallback path.
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

function invoke(handler, body) {
  return new Promise((resolve) => {
    const chunks = [];
    const res = {
      statusCode: 200, headers: {},
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      end(c) { if (c) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(String(c))); resolve({ statusCode: this.statusCode, buffer: Buffer.concat(chunks) }); }
    };
    handler({ method: 'POST', body }, res);
  });
}

async function runTests() {
  console.log('--- TEST: Deterministic fallback when the LLM layer fails ---');
  const papers = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../fixtures/ai-art-3papers.json'), 'utf8'));
  const req = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../fixtures/ai-art-15papers.request.json'), 'utf8'));

  // Force the LLM path on with a dummy key; offline network-block makes the provider call fail.
  const prevGroq = process.env.GROQ_API_KEY;
  process.env.GROQ_API_KEY = 'dummy-invalid-key-for-test';
  process.env.PREPPT_OFFLINE = '1';
  delete require.cache[require.resolve('../../api/synthesize.js')];
  const synthesizeHandler = require('../../api/synthesize.js');

  try {
    const r = await invoke(synthesizeHandler, { topic: req.topic, papers, audience: 'Consultants', density: 'Balanced', slideCount: 8 });
    assert.strictEqual(r.statusCode, 200, `Expected HTTP 200 (deterministic fallback), got ${r.statusCode}: ${r.buffer.toString('utf8').slice(0, 200)}`);
    const deck = JSON.parse(r.buffer.toString('utf8'));
    assert.ok(Array.isArray(deck.slides) && deck.slides.length > 0, 'Fallback deck must contain slides');
    assert.ok(deck.meta && /deterministic/i.test(String(deck.meta.engine)), `Expected deterministic engine marker, got: ${deck.meta && deck.meta.engine}`);
    assert.ok(deck.meta.llmError, 'Expected deck.meta.llmError to record why the LLM layer was skipped');
    assert.ok(deck.validation && typeof deck.validation.failedCount === 'number', 'Fallback deck must still run the validation self-check');
    console.log(`   ✓ LLM failure fell back to a deterministic deck (${deck.slides.length} slides, engine="${deck.meta.engine}", HTTP 200).`);
  } finally {
    if (prevGroq === undefined) delete process.env.GROQ_API_KEY; else process.env.GROQ_API_KEY = prevGroq;
  }
  console.log('Passed: Deterministic LLM-fallback verified.');
}

runTests().catch(e => { console.error(e.message); process.exit(1); });
