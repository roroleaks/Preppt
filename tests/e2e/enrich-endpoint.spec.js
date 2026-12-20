/**
 * Prompt 12 (P1-5) Enrichment Endpoint, Filters & Default Selection Tests
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const enrichHandler = require('../../api/enrich.js');
const { enrichPapersList } = enrichHandler;
const { selectDefaultPapers } = require('../../public/render-helpers.js');

async function runTests() {
  console.log('--- TEST: POST /api/enrich, Source Filters & Tier-A-First Selection (P1-5) ---');

  const fixture = JSON.parse(
    fs.readFileSync(path.join(__dirname, '../fixtures/audit-selected-15.json'), 'utf8')
  );
  const papers = fixture.papers;

  // 1. Test 15 audit papers with mocked Europe PMC batch lookup
  const mockEpmcLookup = async (cleanDois) => {
    const hits = [];
    for (const d of cleanDois) {
      if (d === '10.1093/humrep/deaf097.669' || d === '10.1093/humrep/dead093.292') {
        hits.push({ doi: d, source: 'MED', pmid: '40000001', journalInfo: { journal: { title: 'Human Reproduction' } }, pubTypeList: { pubType: ['Journal Article'] } });
      } else if (d === '10.22178/pos.122-2' || d.startsWith('10.18203/') || d.startsWith('10.3724/')) {
        hits.push({ doi: d, source: 'CTX', pmid: '', journalTitle: 'Non-MEDLINE Journal' });
      } else if (d === '10.1016/j.gofs.2024.01.001') {
        hits.push({ doi: d, source: 'MED', pmid: '40000002', language: 'fre', journalInfo: { journal: { title: 'Gynecologie Obstetrique Fertilite' } } });
      } else {
        hits.push({ doi: d, source: 'MED', pmid: '40000003', journalInfo: { journal: { title: 'Journal of Assisted Reproduction and Genetics' } } });
      }
    }
    return { ok: true, hits };
  };

  const enrichedMap = await enrichPapersList(papers, { httpGetImpl: mockEpmcLookup });

  assert.strictEqual(enrichedMap['conf-humrep-1'].publicationKind, 'conference-abstract', 'HumRep deaf DOI must be conference-abstract');
  assert.strictEqual(enrichedMap['conf-humrep-2'].publicationKind, 'conference-abstract', 'HumRep dead DOI must be conference-abstract');
  assert.strictEqual(enrichedMap['ds-zenodo-1'].publicationKind, 'dataset', '10.5281 DOI must be dataset');
  assert.strictEqual(enrichedMap['ds-zenodo-1'].assuranceTier, 'C', 'Dataset must be Tier C');
  assert.strictEqual(enrichedMap['fr-paper-1'].language, 'fr', 'French paper language must be fr');

  const hispanaId = String(papers.find(p => /hispana/i.test(p.journal || '')).id);
  assert.strictEqual(enrichedMap[hispanaId].publicationKind, 'thesis', 'Hispana record must be thesis');
  assert.strictEqual(enrichedMap[hispanaId].assuranceTier, 'C', 'Hispana thesis must be Tier C');

  const pmcRecord = papers[2];
  assert.strictEqual(enrichedMap[pmcRecord.id].journalDisplayName, 'Journal of Assisted Reproduction and Genetics', 'PubMed Central journal placeholder must be replaced');

  // 2. Default filter test: at least 7 papers excluded from audit-selected-15
  const merged = papers.map(p => ({ ...p, ...enrichedMap[p.id] }));
  const defaultFilters = {
    includeConference: false,
    includePreprints: false,
    includeDatasetsTheses: false,
    englishOnly: true,
    includeLowAssurance: false
  };
  const { selected, excluded } = selectDefaultPapers(merged, 15, defaultFilters);
  assert(excluded.length >= 7, `Expected >= 7 papers excluded by default from audit-selected-15, got ${excluded.length}`);
  assert(selected.every(p => p.assuranceTier === 'A'), 'Default selection must only contain Tier A papers when includeLowAssurance is false');
  console.log(`   ✓ 15 audit papers enriched; ${excluded.length} excluded by default with reasons.`);

  // 3. 100 synthetic papers enriched in < 8 s with <= 5 batched OR-query requests
  let batchCalls = 0;
  const hundredPapers = Array.from({ length: 100 }, (_, i) => ({
    id: `s-${i}`,
    title: `Clinical study ${i}`,
    abstract: 'Clinical pregnancy outcomes were evaluated.',
    journal: 'Reproductive BioMedicine Online',
    doi: `10.1016/j.rbmo.2024.${String(i).padStart(4, '0')}`,
    pmid: ''
  }));
  const t0 = Date.now();
  const hundredMap = await enrichPapersList(hundredPapers, {
    httpGetImpl: async (cleanDois) => {
      batchCalls++;
      assert(cleanDois.length <= 25, 'Each batch must have <= 25 DOIs');
      return {
        ok: true,
        hits: cleanDois.map((d, j) => ({
          doi: d,
          source: 'MED',
          pmid: String(41000000 + j),
          journalInfo: { journal: { title: 'Reproductive BioMedicine Online' } }
        }))
      };
    }
  });
  const elapsed = Date.now() - t0;
  assert(batchCalls <= 5, `Expected <= 5 batched OR-query requests for 100 papers, saw ${batchCalls}`);
  assert(elapsed < 8000, `Expected 100 papers enriched in < 8 s, took ${elapsed} ms`);
  assert.strictEqual(Object.keys(hundredMap).length, 100);
  console.log(`   ✓ 100 synthetic papers enriched in ${elapsed} ms using ${batchCalls} batched requests.`);

  // 4. Handler input validation (> 150 papers -> 400)
  let status = 0;
  let body = '';
  await enrichHandler(
    { method: 'POST', body: { papers: Array.from({ length: 151 }, (_, i) => ({ id: String(i) })) } },
    { setHeader() {}, statusCode: 200, end(s) { status = this.statusCode; body = s; } }
  );
  assert.strictEqual(status, 400, 'More than 150 papers must return HTTP 400');
  console.log('   ✓ POST /api/enrich validation and limits verified.');

  console.log('\nPassed: All Prompt 12 enrichment, filter, and selection tests verified.\n');
}

if (require.main === module) {
  runTests().catch(err => {
    console.error(`✗ Test failed: ${err.message}`);
    process.exit(1);
  });
}

module.exports = { runTests };
