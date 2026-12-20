/**
 * Batch Paper Enrichment Endpoint (POST /api/enrich)
 * Computes assuranceTier, indexedIn, publicationKind, language, studyDesign,
 * journalDisplayName, and exclusion/caution reasons for up to 150 papers.
 */
const { lookupEuropePmcDoiBatch, assignAssuranceTier } = require('../lib/venue-assurance.js');
const { detectStudyDesign, detectIsConferenceAbstract, classifyMetricDomain } = require('../lib/evidence-extractor.js');
const { isEnglishText } = require('../lib/text-rules.js');

const MAX_BODY_BYTES = 1024 * 1024; // 1 MB
const MAX_PAPERS = 150;
const BATCH_SIZE = 25;
const MAX_IN_FLIGHT = 3;
const DEFAULT_BUDGET_MS = 7500;

async function parseBodyWithLimit(req) {
  if (req.body && typeof req.body === 'object') {
    const size = Buffer.byteLength(JSON.stringify(req.body), 'utf8');
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('Payload too large'), { statusCode: 413 });
    return req.body;
  }
  if (typeof req.body === 'string') {
    if (Buffer.byteLength(req.body, 'utf8') > MAX_BODY_BYTES) {
      throw Object.assign(new Error('Payload too large'), { statusCode: 413 });
    }
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > MAX_BODY_BYTES) {
        req.destroy();
        return reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function classifyPublicationKind(paper = {}, epmcMeta = null, studyDesign = '') {
  const doi = String(paper.doi || '').trim().replace(/^https?:\/\/doi\.org\//i, '');
  const title = String(paper.title || '').trim();
  const journal = String(paper.journal || '').toLowerCase();
  const pubTypeStr = [
    paper.pubType,
    paper.type,
    paper.openAlexType,
    paper.crossrefType,
    ...(epmcMeta?.pubTypes || [])
  ].flat().filter(Boolean).join(' ').toLowerCase();

  if (
    /^10\.1093\/humrep\/dea[a-z]\d+\.\d+$/i.test(doi) ||
    /^[OP]-\d+\s/i.test(title) ||
    /meeting\s+abstract|conference\s+abstract|proceedings-article|supplement|suppl/i.test(`${pubTypeStr} ${journal}`) ||
    detectIsConferenceAbstract(paper)
  ) {
    return 'conference-abstract';
  }
  if (/^10\.(?:5281|6084)\//i.test(doi) || /\bdataset\b/i.test(pubTypeStr)) {
    return 'dataset';
  }
  if (
    /\b(?:biorxiv|medrxiv|arxiv|ssrn|research\s+square)\b/i.test(`${journal} ${paper.source || ''} ${pubTypeStr}`) ||
    epmcMeta?.indexedIn === 'PPR' ||
    /\bpreprint\b/i.test(pubTypeStr)
  ) {
    return 'preprint';
  }
  if (
    /\b(?:dissertation|thesis)\b/i.test(`${pubTypeStr} ${title} ${journal}`) ||
    /\bhispana\b/i.test(journal)
  ) {
    return 'thesis';
  }
  if (/\b(?:book-chapter|book\s+chapter|monograph)\b/i.test(pubTypeStr)) {
    return 'book-chapter';
  }
  if (/\b(?:guideline|consensus|practice\s+guideline)\b/i.test(`${pubTypeStr} ${title}`) || /consensus/i.test(studyDesign)) {
    return 'consensus/guideline';
  }
  if (/systematic\s+review|meta-analysis/i.test(studyDesign)) {
    return 'systematic-review';
  }
  if (/narrative\s+review/i.test(studyDesign)) {
    return 'narrative-review';
  }
  if (/\b(?:journal-article|journal\s+article|article)\b/i.test(pubTypeStr) || doi || paper.pmid) {
    return 'journal-article';
  }
  return 'other';
}

function detectLanguage(paper = {}, epmcMeta = null) {
  const metaLang = String(paper.language || epmcMeta?.language || '').trim().toLowerCase();
  if (metaLang) {
    if (metaLang === 'eng' || metaLang === 'en' || metaLang === 'english') return 'en';
    if (/^[a-z]{2,3}$/.test(metaLang)) return metaLang.slice(0, 2);
  }
  const text = `${paper.title || ''} ${paper.abstract || paper.abstract_summary || ''}`.trim();
  if (!text) return 'en';
  if (isEnglishText(text)) return 'en';
  if (/[\u4e00-\u9fff]/.test(text)) return 'zh';
  if (/\b(?:salud|estudio|embrion|reproducción|conclusiones|métodos|datos)\b/i.test(text) || /[ñáéíóú¿¡]/i.test(text)) return 'es';
  if (/\b(?:étude|résultats|chez|avec|pour|dans|selon)\b/i.test(text) || /[àâçèéêëîïôùûü]/i.test(text)) return 'fr';
  return 'non-en';
}

function resolveJournalDisplayName(paper = {}, epmcMeta = null) {
  const raw = String(paper.journal || '').trim();
  const isPlaceholder = !raw || /^(?:pubmed\s+central|academic\s+journal|scholarly\s+journal|unknown)$/i.test(raw);
  if (isPlaceholder && epmcMeta) {
    const better = String(epmcMeta.journalTitle || epmcMeta.isoAbbreviation || '').trim();
    if (better && !/^pubmed\s+central$/i.test(better)) return better;
  }
  return raw || 'Academic Journal';
}

function buildReasons({ assuranceTier, publicationKind, language }) {
  const reasons = [];
  if (publicationKind === 'conference-abstract') reasons.push('Conference abstract');
  if (publicationKind === 'preprint') reasons.push('Preprint');
  if (publicationKind === 'dataset') reasons.push('Dataset');
  if (publicationKind === 'thesis') reasons.push('Thesis');
  if (language && language !== 'en') reasons.push(`Not English (${language})`);
  if (assuranceTier === 'B' || assuranceTier === 'unknown') reasons.push('Not PubMed-indexed');
  return reasons;
}

async function enrichPapersList(papers = [], { httpGetImpl = null, budgetMs = DEFAULT_BUDGET_MS, timeoutMs = 4500 } = {}) {
  const startMs = Date.now();
  const offline = process.env.PREPPT_OFFLINE === '1' && !httpGetImpl;
  const epmcByDoi = new Map();
  const failedDois = new Set();

  // Identify DOIs needing Europe PMC lookup (skip PMID, EPMC MED, or no DOI)
  const doisToLookup = [];
  for (const paper of papers) {
    const pmid = String(paper.pmid || '').trim();
    const fromEpmcMed = (paper.source === 'epmc' || (Array.isArray(paper.sources) && paper.sources.includes('Europe PMC'))) &&
      (paper.indexedIn === 'MED' || Boolean(pmid));
    const doi = String(paper.doi || '').trim().replace(/^https?:\/\/doi\.org\//i, '');
    if (doi && !pmid && !fromEpmcMed) {
      doisToLookup.push(doi);
    }
  }

  const uniqueDois = [...new Set(doisToLookup)];
  if (!offline && uniqueDois.length > 0) {
    const batches = [];
    for (let i = 0; i < uniqueDois.length; i += BATCH_SIZE) {
      batches.push(uniqueDois.slice(i, i + BATCH_SIZE));
    }
    let nextBatch = 0;
    const workers = Array.from({ length: Math.min(MAX_IN_FLIGHT, batches.length) }, async () => {
      while (nextBatch < batches.length) {
        if (Date.now() - startMs >= budgetMs) break;
        const batch = batches[nextBatch++];
        const res = await lookupEuropePmcDoiBatch(batch, { timeoutMs, httpGetImpl });
        if (res.ok && res.byDoi) {
          for (const [k, v] of res.byDoi.entries()) epmcByDoi.set(k, v);
        } else {
          for (const d of batch) failedDois.add(d.toLowerCase());
        }
      }
    });
    await Promise.all(workers);
  }

  const results = {};
  for (let i = 0; i < papers.length; i++) {
    const paper = papers[i] || {};
    const id = String(paper.id || paper.doi || paper.pmid || `p-${i}`);
    const pmid = String(paper.pmid || '').trim();
    const doiClean = String(paper.doi || '').trim().replace(/^https?:\/\/doi\.org\//i, '').toLowerCase();
    const fromEpmcMed = (paper.source === 'epmc' || (Array.isArray(paper.sources) && paper.sources.includes('Europe PMC'))) &&
      (paper.indexedIn === 'MED' || Boolean(pmid));

    let epmcMeta = null;
    if (fromEpmcMed) {
      epmcMeta = { ok: true, indexedIn: 'MED', pmid };
    } else if (doiClean && epmcByDoi.has(doiClean)) {
      epmcMeta = epmcByDoi.get(doiClean);
    } else if (doiClean && !pmid && (offline || failedDois.has(doiClean) || Date.now() - startMs >= budgetMs)) {
      epmcMeta = { ok: false, error: offline ? 'Offline' : 'Budget/lookup unavailable' };
    }

    const tierInfo = assignAssuranceTier(paper, epmcMeta);
    let studyDesign = detectStudyDesign(paper.title || '', paper, paper.abstract || paper.abstract_summary || '');
    if (classifyMetricDomain(paper.abstract || paper.abstract_summary || '') === 'technical' && !/review|trial|meta-analysis/i.test(studyDesign)) {
      studyDesign = 'Technical / model-development study';
    }
    const publicationKind = classifyPublicationKind(paper, epmcMeta, studyDesign);
    const language = detectLanguage(paper, epmcMeta);
    const journalDisplayName = resolveJournalDisplayName(paper, epmcMeta);

    // Ensure repository/thesis/dataset/preprint are Tier C even if DOI + journal exist
    let assuranceTier = tierInfo.assuranceTier;
    let indexedIn = tierInfo.indexedIn;
    if (['dataset', 'thesis', 'preprint'].includes(publicationKind) && assuranceTier !== 'A') {
      assuranceTier = 'C';
    }
    if (publicationKind === 'preprint' && indexedIn === 'none') {
      indexedIn = 'PPR';
    }

    const reasons = buildReasons({ assuranceTier, publicationKind, language });
    results[id] = {
      assuranceTier,
      indexedIn,
      publicationKind,
      language,
      studyDesign,
      journalDisplayName,
      reasons
    };
  }

  return results;
}

module.exports = async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }
  if (req.method !== 'POST') {
    res.statusCode = 405;
    return res.end(JSON.stringify({ error: 'Method not allowed.' }));
  }

  try {
    const data = await parseBodyWithLimit(req);
    const papers = Array.isArray(data?.papers) ? data.papers : null;
    if (!papers) {
      res.statusCode = 400;
      return res.end(JSON.stringify({ error: 'Invalid request: papers array is required.' }));
    }
    if (papers.length > MAX_PAPERS) {
      res.statusCode = 400;
      return res.end(JSON.stringify({ error: `Maximum ${MAX_PAPERS} papers allowed per request.` }));
    }

    const results = await enrichPapersList(papers);
    res.statusCode = 200;
    return res.end(JSON.stringify({ results }));
  } catch (err) {
    if (err && err.statusCode === 413) {
      res.statusCode = 413;
      return res.end(JSON.stringify({ error: 'Request payload too large.' }));
    }
    console.error('Enrich error:', err);
    res.statusCode = 500;
    return res.end(JSON.stringify({ error: 'Enrichment failed. Please retry.' }));
  }
};

module.exports.enrichPapersList = enrichPapersList;
module.exports.classifyPublicationKind = classifyPublicationKind;
module.exports.detectLanguage = detectLanguage;
