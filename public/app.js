/**
 * Preppt — Scientific Literature to Presentation
 * Client-Side Workflow Controller (Steps 1 through 10)
 */

const { escapeHtml, safeUrl } = window.PrepptRenderHelpers;

// Application Workflow State (Section 7 Canonical Data Model for Active Run)

// ==========================================
// PROMPT BUG-5: USER NOTE PERSISTENCE HELPERS
// ==========================================
const PREPPT_NOTES_STORAGE_KEY = 'preppt:notes:v1';

function persistNotesToStorage() {
  try {
    const notesMap = {};
    (state.allPapers || []).forEach(p => {
      const key = p.id || p.doi || p.title;
      if (p.userNote && p.userNote.trim()) {
        notesMap[key] = p.userNote.trim();
      }
    });
    localStorage.setItem(PREPPT_NOTES_STORAGE_KEY, JSON.stringify(notesMap));
  } catch (e) {
    console.warn('Failed to persist notes to localStorage:', e);
  }
}

function restoreNotesFromStorage() {
  try {
    const raw = localStorage.getItem(PREPPT_NOTES_STORAGE_KEY);
    if (!raw) return;
    const notesMap = JSON.parse(raw);
    (state.allPapers || []).forEach(p => {
      const key = p.id || p.doi || p.title;
      if (notesMap[key]) {
        p.userNote = notesMap[key];
      }
    });
    (state.selectedPapers || []).forEach(p => {
      const key = p.id || p.doi || p.title;
      if (notesMap[key]) {
        p.userNote = notesMap[key];
      }
    });
  } catch (e) {
    console.warn('Failed to restore notes from localStorage:', e);
  }
}

const projectRun = {
  project_name: 'Preppt – Scientific Literature to Presentation',
  topic: '',
  presentation_title: '',
  target_paper_count: 8,
  publication_start_year: 2019,
  audience: 'Postgraduate',
  slide_count: 10,
  slide_density: 'Balanced',
  proposed_keywords: [],
  approved_keywords: [],
  pmc_search_strategy: '',
  semantic_scholar_search_strategy: '',
  retrieval_status: 'idle', // 'idle' | 'in_progress' | 'completed' | 'partial_failure'
  retrieved_papers: [],
  deduplicated_papers: [],
  ranked_papers: [],
  selected_papers: [],
  removed_papers: [],
  research_gaps: [],
  slides: [],
  references: [],
  word_export_status: 'not_started' // 'not_started' | 'ready' | 'exported' | 'failed'
};

const state = {
  projectRun,

  // Direct getters & setters linked to canonical projectRun model
  get topic() { return this.projectRun.topic; },
  set topic(v) { this.projectRun.topic = v; },
  get shortTitle() { return this.projectRun.presentation_title; },
  set shortTitle(v) { this.projectRun.presentation_title = v; },
  get targetPapers() { return this.projectRun.target_paper_count; },
  set targetPapers(v) { this.projectRun.target_paper_count = Number(v); },
  get startYear() { return this.projectRun.publication_start_year; },
  set startYear(v) { this.projectRun.publication_start_year = Number(v); },
  get audience() { return this.projectRun.audience; },
  set audience(v) { this.projectRun.audience = v; },
  get slideCount() { return this.projectRun.slide_count; },
  set slideCount(v) { this.projectRun.slide_count = Number(v); },
  get density() { return this.projectRun.slide_density; },
  set density(v) { this.projectRun.slide_density = v; },

  get allPapers() { return this.projectRun.ranked_papers; },
  set allPapers(v) { this.projectRun.ranked_papers = v; },
  get selectedPapers() { return this.projectRun.selected_papers; },
  set selectedPapers(v) { this.projectRun.selected_papers = v; },

  // Step 2 & 3 working caches
  approvedKeywords: {
    primaryKeywords: [],
    synonyms: [],
    meshConcepts: []
  },
  approvedStrategy: {
    pmc: {},
    semanticScholar: {}
  },

  // Step 7 & 8 Presentation Deck
  deck: null,

  currentStep: 1
};

// Expose activeProjectRun globally for easy inspection
window.activeProjectRun = state.projectRun;

// ==========================================
// UTILITY FUNCTIONS
// ==========================================
const PER = window.PrepptEvidenceRules;

function cleanHtmlText(text) {
  if (!text) return '';
  return text
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanQueryKeywords(topic) {
  return topic
    .replace(/[^\w\s-]/g, ' ')
    .replace(/\b(the|and|for|with|from|between|into|through|during|before|after|above|below|to|of|in|on|at|by|a|an)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeTitle(t) {
  return cleanHtmlText(t).toLowerCase().replace(/[^a-z0-9]/g, '');
}

function showToast(msg, duration = 3500) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.style.display = 'block';
  setTimeout(() => {
    toast.style.display = 'none';
  }, duration);
}

/** Shows (or clears) an inline, screen-reader-announced error under a field (audit D-27 / D-28). */
function setFieldError(inputId, message) {
  const input = document.getElementById(inputId);
  const err = document.getElementById(`${inputId}-error`);
  if (input) {
    if (message) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    const describedBy = new Set((input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean));
    if (err) describedBy.add(err.id);
    input.setAttribute('aria-describedby', [...describedBy].join(' '));
  }
  if (err) {
    err.textContent = message || '';
    err.hidden = !message;
  }
}

function failField(inputId, message) {
  setFieldError(inputId, message);
  showToast(`Validation Error: ${message}`);
  const el = document.getElementById(inputId);
  if (el) el.focus();
}

function setStepNav(stepNum) {
  state.currentStep = stepNum;
  const steps = [
    { n: 1, label: 'Step 1' },
    { n: 2, label: 'Step 2' },
    { n: 3, label: 'Step 3' },
    { n: 4, label: 'Step 4' },
    { n: 6, label: 'Step 5' },
    { n: 8, label: 'Step 6' }
  ];
  steps.forEach(s => {
    const el = document.getElementById(`step-nav-${s.n}`);
    if (!el) return;
    el.classList.remove('active', 'done', 'completed');
    const tag = el.querySelector('.pipeline-step-tag');
    el.removeAttribute('aria-current');
    if (s.n === stepNum) {
      el.classList.add('active');
      el.setAttribute('aria-current', 'step');
      const bar = document.getElementById('pipeline');
      if (bar && bar.scrollWidth > bar.clientWidth) bar.scrollLeft = Math.max(0, el.offsetLeft - 8);
      if (tag) {
        tag.className = 'pipeline-step-tag active';
        tag.textContent = `${s.label} • Active`;
      }
    } else if (s.n < stepNum) {
      el.classList.add('done');
      if (tag) {
        tag.className = 'pipeline-step-tag done';
        tag.textContent = `${s.label} • Done`;
      }
    } else {
      if (tag) {
        tag.className = 'pipeline-step-tag muted';
        tag.textContent = s.label;
      }
    }
  });
}

// ==========================================
// STEP 1: VALIDATION & KEYWORD PROPOSAL
// ==========================================
async function handleStep1Submit(e) {
  e.preventDefault();

  const topic = document.getElementById('topic-input').value.trim();
  const shortTitle = document.getElementById('short-title-input').value.trim();
  const targetPapers = Number(document.getElementById('target-papers-input').value);
  const startYear = Number(document.getElementById('start-year-input').value);
  const audience = document.getElementById('audience-select').value;
  const slideCount = Number(document.getElementById('slide-count-input').value);
  const density = document.getElementById('density-select').value;
  const visualStyle = (document.getElementById('visual-style-input')?.value || 'Scientific pictorial').trim();

  // Strict Validation: Prevent continuation if any required field is missing or invalid
  const allowedAudiences = ['Public audience', 'Undergraduate', 'Postgraduate', 'Consultants', 'Mixed audience'];
  const allowedDensities = ['Detailed', 'Balanced', 'Short bullet points'];
  const allowedVisualStyles = ['Photographic', 'Illustrative', 'Scientific pictorial', 'Cinematic 3D'];
  const currentYear = new Date().getFullYear();

  ['topic-input', 'short-title-input', 'target-papers-input', 'start-year-input', 'slide-count-input'].forEach(id => setFieldError(id, ''));
  const rawTarget = document.getElementById('target-papers-input').value.trim();
  const rawYear = document.getElementById('start-year-input').value.trim();
  const rawSlides = document.getElementById('slide-count-input').value.trim();

  if (!topic) return failField('topic-input', 'Topic is required.');
  if (topic.length > 300) return failField('topic-input', 'Topic must not exceed 300 characters.');
  if (!shortTitle) return failField('short-title-input', 'Short presentation title is required.');
  if (!/^\d+$/.test(rawTarget) || isNaN(targetPapers) || targetPapers < 3 || targetPapers > 50) {
    return failField('target-papers-input', 'Target number of papers must be a whole number from 3 to 50.');
  }
  if (!/^\d{4}$/.test(rawYear) || isNaN(startYear) || startYear < 1900 || startYear > currentYear) {
    return failField('start-year-input', `Publication start year must be a year from 1900 to ${currentYear}.`);
  }
  if (!/^\d+$/.test(rawSlides) || isNaN(slideCount) || slideCount < 8 || slideCount > 30) {
    return failField('slide-count-input', 'Number of slides must be a whole number from 8 to 30.');
  }
  if (!allowedAudiences.includes(audience)) {
    showToast('Validation Error: Please select an approved audience category.');
    document.getElementById('audience-select').focus();
    return;
  }
  if (!slideCount || slideCount < 8 || slideCount > 30 || isNaN(slideCount)) {
    showToast('Validation Error: Number of slides must be between 8 and 30 (required for complete narrative arc).');
    document.getElementById('slide-count-input').focus();
    return;
  }
  if (!allowedDensities.includes(density)) {
    showToast('Validation Error: Please select an approved slide density.');
    document.getElementById('density-select').focus();
    return;
  }
  if (!allowedVisualStyles.includes(visualStyle)) {
    showToast('Validation Error: Please select an approved PPT visuals style.');
    return;
  }

  // Store in state
  state.topic = topic;
  state.shortTitle = shortTitle;
  state.targetPapers = targetPapers;
  state.startYear = startYear;
  state.audience = audience;
  state.slideCount = slideCount;
  state.density = density;
  state.visualStyle = visualStyle;

  // Propose keywords via API
  const btn = document.getElementById('btn-to-keywords');
  btn.disabled = true;
  btn.innerHTML = '<span>Proposing Keywords...</span>';

  try {
    const res = await fetch('/api/propose-keywords', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: state.topic })
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const kwData = await res.json();

    // Populate Step 2 inputs with newline-separated terms (no commas)
    document.getElementById('kw-primary-input').value = (kwData.primaryKeywords || []).join('\n');
    document.getElementById('kw-synonyms-input').value = (kwData.synonyms || []).join('\n');
    document.getElementById('kw-mesh-input').value = (kwData.meshConcepts || []).join('\n');

    // Transition to Step 2
    document.getElementById('step-1-section').style.display = 'none';
    document.getElementById('step-2-section').style.display = 'block';
    setStepNav(2);
    saveSession();
    document.getElementById('step-2-section').scrollIntoView({ behavior: 'smooth' });
  } catch (err) {
    console.error('Keyword proposal error:', err);
    showToast(`Keyword proposal error: ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<span>Propose Search Keywords</span><span class="btn-arrow">→</span>';
  }
}

// ==========================================
// STEP 2: APPROVE KEYWORDS -> BUILD STRATEGY
// ==========================================
async function handleApproveKeywords() {
  const parseKeywordLines = (val) => (val || '')
    .split('\n')
    .map(s => s.trim().replace(/^[•\-\*]\s*/, '').replace(/[,\/]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const primary = parseKeywordLines(document.getElementById('kw-primary-input').value);
  const synonyms = parseKeywordLines(document.getElementById('kw-synonyms-input').value);
  const mesh = parseKeywordLines(document.getElementById('kw-mesh-input').value);

  if (primary.length === 0) {
    showToast('Please specify at least one primary keyword.');
    return;
  }

  state.approvedKeywords = {
    primaryKeywords: primary,
    synonyms,
    meshConcepts: mesh
  };
  state.projectRun.approved_keywords = [...primary, ...synonyms, ...mesh];

  const btn = document.getElementById('btn-approve-keywords');
  btn.disabled = true;
  btn.innerHTML = '<span>Building Strategy...</span>';

  try {
    const res = await fetch('/api/build-strategy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: state.topic,
        primaryKeywords: primary,
        synonyms,
        meshConcepts: mesh,
        startYear: state.startYear
      })
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const stratData = await res.json();

    state.approvedStrategy = stratData;

    // Populate Step 3 Strategy review textareas
    document.getElementById('pmc-query-input').value = stratData.pmc.query;
    document.getElementById('pmc-filters-text').textContent = stratData.pmc.filters;
    document.getElementById('s2-query-input').value = stratData.semanticScholar.query;
    document.getElementById('s2-filters-text').textContent = `Year: ${stratData.semanticScholar.yearFilter}`;

    // Transition to Step 3
    document.getElementById('step-2-section').style.display = 'none';
    document.getElementById('step-3-section').style.display = 'block';
    setStepNav(3);
    saveSession();
    document.getElementById('step-3-section').scrollIntoView({ behavior: 'smooth' });
    showToast('Keywords approved. Please review your dual-engine search strategy.');
  } catch (err) {
    console.error('Strategy build error:', err);
    showToast(`Strategy error: ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Approve Keywords';
  }
}

// ==========================================
// STEP 3: APPROVE STRATEGY -> RETRIEVE PAPERS
// ==========================================
async function handleApproveStrategy() {
  // Capture any user edits to queries
  const userPmcQuery = document.getElementById('pmc-query-input').value.trim();
  const userS2Query = document.getElementById('s2-query-input').value.trim();

  state.approvedStrategy.pmc.query = userPmcQuery;
  state.approvedStrategy.semanticScholar.query = userS2Query;

  state.projectRun.pmc_search_strategy = userPmcQuery;
  state.projectRun.semantic_scholar_search_strategy = userS2Query;

  // Transition to Retrieval (Step 4 & 5)
  document.getElementById('step-3-section').style.display = 'none';
  const step4El = document.getElementById('step-4-section') || document.getElementById('retrieval-progress-box');
  if (step4El) step4El.style.display = 'block';
  setStepNav(4);

  await executeLiteratureRetrieval();
}

/**
 * SECTION 5: FAILURE HANDLING
 * If one API fails:
 * 1. Retry automatically.
 * 2. If it continues to fail, use the other source.
 * 3. Show a clear non-blocking warning identifying the unavailable source.
 * 4. Continue with partial results when possible.
 * 5. Never fabricate missing metadata or papers.
 */
async function fetchWithRetry(fetchFn, sourceName, maxRetries = 2) {
  let lastError = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      if (attempt > 0) {
        console.warn(`[Auto-Retry] Retrying ${sourceName} (attempt ${attempt + 1}/${maxRetries + 1})...`);
        // Backoff wait for rate limits: 1500ms, 3000ms
        await new Promise(res => setTimeout(res, 1500 * attempt));
      }
      const data = await fetchFn();
      return { success: true, data, sourceName };
    } catch (err) {
      lastError = err;
      console.warn(`${sourceName} attempt ${attempt + 1} failed: ${err.message}`);
    }
  }
  return { success: false, error: lastError, sourceName, data: [] };
}

// ==========================================
// STEP 4 & 5: RETRIEVAL, DEDUP & RELEVANCE
// ==========================================
async function executeLiteratureRetrieval() {
  const progressFill = document.getElementById('retrieval-progress-bar') || document.getElementById('progress-fill');
  const progressStatus = document.getElementById('retrieval-status-label') || document.getElementById('progress-status-text');
  const progressDetails = document.getElementById('retrieval-progress-details') || document.getElementById('progress-subtext');
  const warningBanner = document.getElementById('api-warning-banner');
  const step4Box = document.getElementById('step-4-section') || document.getElementById('retrieval-progress-box');

  state.projectRun.retrieval_status = 'in_progress';

  if (progressFill) progressFill.style.width = '20%';
  if (progressStatus) progressStatus.textContent = 'Executing dual queries in Europe PMC & Semantic Scholar...';
  if (progressDetails) progressDetails.textContent = `Applying date rule: >= ${state.startYear} and <= ${new Date().getFullYear()}`;

  // Reset any previous warning
  if (warningBanner) {
    warningBanner.style.display = 'none';
    warningBanner.innerHTML = '';
  }

  // Fetch more candidates than requested target to ensure target after dedup & ranking
  const pageSize = Math.max(state.targetPapers * 3, 30);

  try {
    if (progressFill) progressFill.style.width = '50%';

    // Step 4 & Section 5: Dual search with automatic retries
    const [epmcResult, s2Result] = await Promise.all([
      fetchWithRetry(() => fetchEuropePMC(state.approvedStrategy.pmc.query, pageSize), 'Europe PMC', 2),
      fetchWithRetry(() => fetchSemanticScholar(state.approvedStrategy.semanticScholar.query, pageSize, state.approvedStrategy.semanticScholar.yearFilter), 'Semantic Scholar', 2)
    ]);

    // Section 5: Check if one source failed or returned 0 hits due to upstream rate limits
    let unavailableSourceWarning = '';
    const epmcCount = epmcResult.data?.length || 0;
    const s2Count = s2Result.data?.length || 0;

    const hasAlex = s2Result.data?.some(p => p.source === 'openalex');
    const hasCross = s2Result.data?.some(p => p.source === 'crossref');
    if (hasAlex || hasCross) {
      const fbList = [];
      if (hasAlex) fbList.push('OpenAlex');
      if (hasCross) fbList.push('Crossref');
      unavailableSourceWarning = `Semantic Scholar was unavailable (rate-limited). Preppt retrieved ${s2Result.data.length} candidate studies via ${fbList.join(' & ')} fallback.`;
    } else if (!epmcResult.success && s2Result.success) {
      unavailableSourceWarning = `Europe PMC was temporarily unavailable after automatic retries (${epmcResult.error?.message || 'Connection timeout'}). The system successfully continued using partial results retrieved from Semantic Scholar.`;
    } else if (epmcResult.success && !s2Result.success) {
      unavailableSourceWarning = `Semantic Scholar was temporarily unavailable after automatic retries (${s2Result.error?.message || 'Connection timeout'}). The system successfully continued using partial results retrieved from Europe PMC.`;
    } else if (epmcCount > 0 && s2Count === 0) {
      unavailableSourceWarning = `Semantic Scholar reached its upstream request limit (HTTP 429). The system continued seamlessly using ${epmcCount} eligible studies retrieved from Europe PMC.`;
    } else if (s2Count > 0 && epmcCount === 0) {
      unavailableSourceWarning = `Europe PMC was temporarily unavailable. The system continued seamlessly using ${s2Count} eligible studies retrieved from Semantic Scholar.`;
    }

    if (unavailableSourceWarning) {
      if (warningBanner) {
        warningBanner.style.display = 'flex';
        warningBanner.innerHTML = `<span class="warning-icon">⚠️</span><div><strong>API Resilience Notice:</strong> ${escapeHtml(unavailableSourceWarning)}</div>`;
      }
      showToast('Notice: Continued with partial results from available source.');
    }

    // If both failed, show error and return
    if (!epmcResult.success && !s2Result.success) {
      if (warningBanner) {
        warningBanner.style.display = 'flex';
        warningBanner.innerHTML = `<span class="warning-icon">❌</span><div><strong>Both Europe PMC and Semantic Scholar APIs failed after automatic retries.</strong> Please check your network connection or revise your search strategy.</div>`;
      }
      showToast('Error: Both literature APIs failed after automatic retries.');
      if (step4Box) step4Box.style.display = 'none';
      document.getElementById('step-3-section').style.display = 'block';
      state.projectRun.retrieval_status = 'failed';
      return;
    }

    const epmcPapers = epmcResult.data || [];
    const s2Papers = s2Result.data || [];

    if (progressFill) progressFill.style.width = '75%';
    if (progressStatus) progressStatus.textContent = 'Normalizing records & removing duplicates...';

    // Section 5: Never fabricate missing metadata or papers
    const mergedRaw = [...epmcPapers, ...s2Papers];

    // Populate retrieval statistics grid
    const totalFoundEl = document.getElementById('stat-total-found');
    if (totalFoundEl) totalFoundEl.textContent = mergedRaw.length;
    const epmcCountEl = document.getElementById('stat-epmc-count');
    if (epmcCountEl) epmcCountEl.textContent = epmcPapers.length;
    const s2CountEl = document.getElementById('stat-s2-count');
    if (s2CountEl) s2CountEl.textContent = s2Papers.length;

    if (mergedRaw.length === 0) {
      showToast(`No literature records retrieved from ${state.startYear} to present.`);
      const zeroAlert = document.getElementById('zero-results-alert');
      if (zeroAlert) {
        zeroAlert.style.display = 'block';
        const msgEl = document.getElementById('zero-results-message');
        if (msgEl) {
          msgEl.textContent = `No eligible records were retrieved matching the current search strategy and date filter (${state.startYear} to ${new Date().getFullYear()}).`;
        }
      }
      if (progressStatus) progressStatus.textContent = 'Retrieval complete: 0 candidate records found.';
      state.projectRun.retrieval_status = 'failed';
      return;
    }

    // Hide any prior zero alert if papers found
    const zeroAlert = document.getElementById('zero-results-alert');
    if (zeroAlert) zeroAlert.style.display = 'none';

    // Step 5: Deduplication
    const { unique } = deduplicatePapers(mergedRaw);

    const dupesEl = document.getElementById('stat-duplicates-removed');
    if (dupesEl) dupesEl.textContent = mergedRaw.length - unique.length;
    const finalRankedEl = document.getElementById('stat-final-ranked');
    if (finalRankedEl) finalRankedEl.textContent = unique.length;

    const metricsGrid = document.getElementById('retrieval-metrics-grid');
    if (metricsGrid) metricsGrid.style.display = 'grid';

    // Server-side batch enrichment (assurance tier, publicationKind, language, studyDesign, journalDisplayName)
    if (progressStatus) progressStatus.textContent = 'Checking PubMed indexing, study types, and language...';
    try {
      const enrichPayload = unique.slice(0, 150).map(p => ({
        id: p.id,
        doi: p.doi || '',
        pmid: p.pmid || '',
        title: p.title || '',
        abstract: p.abstract || p.abstract_summary || '',
        journal: p.journal || '',
        source: p.source || '',
        sources: p.sources || [],
        indexedIn: p.indexedIn || '',
        pubType: p.pubType || p.publication_type || '',
        type: p.type || ''
      }));
      const enrichRes = await fetch('/api/enrich', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ papers: enrichPayload })
      });
      if (!enrichRes.ok) throw new Error(`HTTP ${enrichRes.status}`);
      const enrichData = await enrichRes.json();
      const map = enrichData?.results || {};
      unique.forEach(p => {
        const info = map[p.id];
        if (info) {
          p.assuranceTier = info.assuranceTier;
          p.indexedIn = info.indexedIn;
          p.publicationKind = info.publicationKind;
          p.language = info.language;
          p.studyDesign = info.studyDesign;
          p.studyType = info.studyDesign || p.studyType;
          p.study_type = info.studyDesign || p.study_type;
          p.journalDisplayName = info.journalDisplayName;
          p.journal = info.journalDisplayName || p.journal;
          p.reasons = info.reasons || [];
        }
      });
    } catch (enrichErr) {
      console.warn('Paper enrichment unavailable:', enrichErr.message);
      unique.forEach(p => {
        if (!p.assuranceTier) p.assuranceTier = 'unknown';
        p.assuranceBadgeLabel = 'Not checked';
        p.enrichFailed = true;
      });
      if (warningBanner) {
        warningBanner.style.display = 'flex';
        warningBanner.innerHTML = `<span class="warning-icon">⚠️</span><div><strong>Source Check Notice:</strong> Venue assurance verification was unavailable (${escapeHtml(enrichErr.message)}). Papers are marked "Not checked".</div>`;
      }
    }

    // Step 5: Relevance Ranking
    const ranked = computeRelevanceRanking(unique, state.topic, state.approvedKeywords);

    state.allPapers = ranked;
    applySourceFiltersAndSelection(true);

    // Restore any existing notes and update literature statistics
    restoreNotesFromStorage();
    updateStatsPanel(state.allPapers);

    // Update canonical Section 7 projectRun
    state.projectRun.retrieved_papers = mergedRaw;
    state.projectRun.deduplicated_papers = unique;
    state.projectRun.ranked_papers = ranked;
    state.projectRun.selected_papers = [...state.selectedPapers];
    state.projectRun.retrieval_status = unavailableSourceWarning ? 'partial_failure' : 'completed';

    if (progressFill) progressFill.style.width = '100%';

    setTimeout(() => {
      if (step4Box) step4Box.style.display = 'none';
      renderStep6ReviewScreen();
      setStepNav(6);
      saveSession();
      document.getElementById('step-6-section').scrollIntoView({ behavior: 'smooth' });
    }, 400);

  } catch (err) {
    console.error('Retrieval error:', err);
    showToast(`Retrieval failed: ${err.message}`);
    if (step4Box) step4Box.style.display = 'none';
    document.getElementById('step-3-section').style.display = 'block';
    state.projectRun.retrieval_status = 'failed';
  }
}

async function fetchEuropePMC(query, pageSize) {
  const currentYear = new Date().getFullYear();
  const params = new URLSearchParams({
    query: query,
    resultType: 'core',
    pageSize: String(pageSize),
    format: 'json'
    // Audit D-05: default Europe PMC relevance order (sorting by citations pulled in famous but off-topic papers)
  });

  const url = `https://www.ebi.ac.uk/europepmc/webservices/rest/search?${params.toString()}`;

  // Evidence-priority arm (RCTs / SRs / meta-analyses on the same concepts, most-cited first)
  const evidenceQuery = state.approvedStrategy?.pmc?.query === query ? state.approvedStrategy?.pmc?.evidenceQuery : '';
  const evidencePromise = evidenceQuery
    ? fetch(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?${new URLSearchParams({
        query: evidenceQuery, resultType: 'core', pageSize: String(Math.min(25, pageSize)), format: 'json', sort: 'CITED desc'
      }).toString()}`).then(r => (r.ok ? r.json() : null)).catch(() => null)
    : Promise.resolve(null);

  const res = await fetch(url);
  if (!res.ok) throw new Error(`Europe PMC HTTP ${res.status}`);
  const json = await res.json();
  let results = json.resultList?.result || [];
  const evidenceJson = await evidencePromise;
  const evidenceResults = evidenceJson?.resultList?.result || [];
  if (evidenceResults.length > 0) {
    const seen = new Set(evidenceResults.map(r => r.id));
    results = [...evidenceResults, ...results.filter(r => !seen.has(r.id))];
  }

  // Robust Fallback Query Relaxation if query was too narrow and returned 0 hits
  if (results.length === 0 && state.topic) {
    // Relaxed query from the approved strategy (first two concept groups), never a bag of topic words
    const fallbackQuery = state.approvedStrategy?.pmc?.fallbackQuery
      || `(TITLE_ABS:"${cleanQueryKeywords(state.topic).replace(/"/g, '')}") AND (PUB_YEAR:[${state.startYear || 2020} TO ${currentYear}])`;
    if (fallbackQuery === query) return [];
    try {
      const fbParams = new URLSearchParams({
        query: fallbackQuery,
        resultType: 'core',
        pageSize: String(pageSize),
        format: 'json'
      });
      const fbRes = await fetch(`https://www.ebi.ac.uk/europepmc/webservices/rest/search?${fbParams.toString()}`);
      if (fbRes.ok) {
        const fbJson = await fbRes.json();
        results = fbJson.resultList?.result || [];
      }
    } catch (fbErr) {
      console.warn('Europe PMC fallback query failed:', fbErr.message);
    }
  }

  return results.map(item => {
    const authorList = parseAuthorsArray(item);
    return {
      // Canonical Section 7 Paper fields
      title: cleanHtmlText(item.title) || 'Untitled Study',
      authors: authorList,
      journal: PER.normaliseJournal(cleanHtmlText(item.journalInfo?.journal?.title || item.journalTitle || '')),
      publication_date: String(PER.normaliseYear(item.pubYear || item.journalInfo?.yearOfPublication) || ''),
      study_type: classifyStudyType(item.title, item.abstractText, item.pubTypeList?.pubType || []),
      publication_type: (Array.isArray(item.pubTypeList?.pubType) ? item.pubTypeList.pubType[0] : item.pubTypeList?.pubType) || 'Journal Article',
      relevance_percentage: 0,
      abstract_summary: PER.sanitizeAbstract(cleanHtmlText(item.abstractText || '')),
      doi: item.doi || '',
      pmid: item.pmid || '',
      pmcid: item.pmcid || '',
      semantic_scholar_id: '',
      citation_count: Number(item.citedByCount || 0),
      source_url: item.pmid ? `https://pubmed.ncbi.nlm.nih.gov/${item.pmid}/` : (item.pmcid ? `https://europepmc.org/article/PMC/${item.pmcid}` : ''),
      full_text_url: item.doi ? `https://doi.org/${item.doi}` : '',
      user_status: 'keep', // 'keep' | 'essential' | 'background' | 'removed'
      user_note: '',

      // Backwards-compatible aliases
      source: 'epmc',
      sources: ['Europe PMC'],
      id: item.id || item.pmid || item.doi || Math.random().toString(36).substring(7),
      authorsString: authorList.join(', '),
      pubDate: String(PER.normaliseYear(item.pubYear || item.journalInfo?.yearOfPublication) || 'n.d.'),
      year: PER.normaliseYear(item.pubYear || item.journalInfo?.yearOfPublication),
      abstract: PER.sanitizeAbstract(cleanHtmlText(item.abstractText || '')),
      citationCount: Number(item.citedByCount || 0),
      isOpenAccess: item.isOpenAccess === 'Y',
      pubType: Array.isArray(item.pubTypeList?.pubType) ? item.pubTypeList.pubType : [item.pubTypeList?.pubType || 'Journal Article'],
      studyType: classifyStudyType(item.title, item.abstractText, item.pubTypeList?.pubType || []),
      userStatus: 'keep',
      userNote: ''
    };
  });
}

function parseAuthorsArray(item) {
  if (Array.isArray(item.authorList?.author)) {
    const names = item.authorList.author.map(a => a.fullName || `${a.lastName || ''} ${a.firstName || ''}`.trim()).filter(Boolean);
    if (names.length > 0) return names;
  }
  if (Array.isArray(item.authors)) {
    const names = item.authors.map(a => (typeof a === 'string' ? a : (a.name || ''))).filter(Boolean);
    if (names.length > 0) return names;
  }
  if (item.authorString) {
    const names = cleanHtmlText(item.authorString).split(/,\s*|;\s*/).map(a => a.trim()).filter(Boolean);
    if (names.length > 0) return names;
  }
  return ['Unknown Authors'];
}

function parseAuthors(item) {
  return parseAuthorsArray(item).join(', ');
}

async function fetchOpenAlex(query, pageSize, startYear) {
  const currentYear = new Date().getFullYear();
  const cleanQ = cleanQueryKeywords(query);

  let results = [];
  // 1. Try server proxy
  try {
    const res = await fetch(`/api/openalex?query=${encodeURIComponent(cleanQ)}&limit=${pageSize}&startYear=${startYear || 2021}&endYear=${currentYear}`);
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json.data) && json.data.length > 0) {
        results = json.data;
      }
    }
  } catch (proxyErr) {
    console.warn('OpenAlex proxy call failed, falling back to direct client call:', proxyErr.message);
  }

  // 2. Direct client fallback with API key and CORS if proxy returns 0 or fails
  if (results.length === 0) {
    try {
      const directUrl = `https://api.openalex.org/works?search=${encodeURIComponent(cleanQ)}&filter=publication_year:${startYear || 2021}-${currentYear}&per_page=${pageSize}`;
      const directRes = await fetch(directUrl);
      if (directRes.ok) {
        const json = await directRes.json();
        results = (json.results || []).map(p => {
          const rawAuthors = (p.authorships || []).map(a => a.author?.display_name).filter(Boolean);
          const doi = p.doi ? p.doi.replace(/^https:\/\/doi\.org\//i, '') : '';
          const pmid = p.ids?.pmid ? p.ids.pmid.replace(/^https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\//i, '').replace(/\/$/, '') : '';
          const pmcid = PER.normalisePmcid(p.ids?.pmcid);
          
          let abstract = '';
          if (p.abstract_inverted_index) {
            const words = [];
            for (const [w, pos] of Object.entries(p.abstract_inverted_index)) {
              if (Array.isArray(pos)) {
                for (const i of pos) words[i] = w;
              }
            }
            abstract = words.filter(Boolean).join(' ');
          }

          return {
            id: p.id || doi || pmid,
            paperId: p.id,
            openalex_id: p.id,
            title: cleanHtmlText(p.title) || 'Untitled Study',
            authors: rawAuthors.length > 0 ? rawAuthors : ['Unknown Authors'],
            authorsString: (rawAuthors.length > 0 ? rawAuthors : ['Unknown Authors']).join(', '),
            journal: PER.normaliseJournal(cleanHtmlText(p.primary_location?.source?.display_name || '')),
            year: PER.normaliseYear(p.publication_year),
            pubDate: String(PER.normaliseYear(p.publication_year) || 'n.d.'),
            publication_date: String(PER.normaliseYear(p.publication_year) || ''),
            abstract: PER.sanitizeAbstract(cleanHtmlText(abstract)),
            abstract_summary: PER.sanitizeAbstract(cleanHtmlText(abstract)),
            citationCount: Number(p.cited_by_count || 0),
            citation_count: Number(p.cited_by_count || 0),
            doi: doi,
            pmid: pmid,
            pmcid: pmcid,
            semantic_scholar_id: '',
            study_type: classifyStudyType(p.title, abstract, [p.type]),
            studyType: classifyStudyType(p.title, abstract, [p.type]),
            openAlexType: p.type || '',
            publication_type: (p.type ? p.type.replace(/-/g, ' ') : 'Journal Article'),
            pubType: [p.type || 'Journal Article'],
            source: 'openalex',
            sources: ['OpenAlex'],
            source_url: p.id || (doi ? `https://doi.org/${doi}` : ''),
            full_text_url: p.open_access?.oa_url || (doi ? `https://doi.org/${doi}` : ''),
            user_status: 'keep',
            user_note: '',
            relevance_percentage: 0
          };
        });
      }
    } catch (directErr) {
      console.warn('OpenAlex direct client call failed:', directErr.message);
    }
  }

  return results.map(item => ({
    ...item,
    authors: Array.isArray(item.authors) ? item.authors : [item.authors || 'Unknown Authors'],
    study_type: classifyStudyType(item.title, item.abstract_summary || item.abstract, [item.openAlexType, item.crossrefType, ...(item.pubType || [])]),
    studyType: classifyStudyType(item.title, item.abstract_summary || item.abstract, [item.openAlexType, item.crossrefType, ...(item.pubType || [])]),
    user_status: 'keep',
    user_note: ''
  }));
}

async function fetchCrossref(query, pageSize, startYear) {
  const currentYear = new Date().getFullYear();
  const cleanQ = cleanQueryKeywords(query);

  let results = [];
  // 1. Try server proxy
  try {
    const res = await fetch(`/api/crossref?query=${encodeURIComponent(cleanQ)}&limit=${pageSize}&startYear=${startYear || 2021}`);
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json.data) && json.data.length > 0) {
        results = json.data;
      }
    }
  } catch (proxyErr) {
    console.warn('Crossref proxy call failed, falling back to direct client call:', proxyErr.message);
  }

  // 2. Direct browser CORS fallback to official Crossref works API (Public REST API - No API Key Required)
  if (results.length === 0) {
    try {
      let directUrl = `https://api.crossref.org/works?query=${encodeURIComponent(cleanQ)}&rows=${pageSize}&sort=relevance&order=desc`;
      if (startYear) {
        directUrl += `&filter=from-pub-date:${startYear}-01-01`;
      }
      const directRes = await fetch(directUrl);
      if (directRes.ok) {
        const json = await directRes.json();
        const items = json.message?.items || [];
        results = items.map(item => {
          const rawTitle = Array.isArray(item.title) ? item.title[0] : (item.title || 'Untitled Study');
          const cleanTitle = (rawTitle || '').replace(/<[^>]+>/g, '').trim();

          let authorsList = ['Unknown Authors'];
          if (Array.isArray(item.author) && item.author.length > 0) {
            const parsed = item.author
              .map(a => [a.given, a.family].filter(Boolean).join(' ') || a.name || '')
              .filter(Boolean);
            if (parsed.length > 0) authorsList = parsed;
          }

          const journal = (Array.isArray(item['container-title']) && item['container-title'][0])
            || (Array.isArray(item['short-container-title']) && item['short-container-title'][0])
            || item.publisher
            || 'Academic Journal';

          const dateParts = item.published?.['date-parts']?.[0]
            || item['published-print']?.['date-parts']?.[0]
            || item['published-online']?.['date-parts']?.[0]
            || item.created?.['date-parts']?.[0];
          const pubYear = (Array.isArray(dateParts) && dateParts.length > 0 && Number(dateParts[0]) > 1900) ? Number(dateParts[0]) : null;

          const doi = item.DOI || '';
          let abstract = item.abstract || '';
          if (abstract) {
            abstract = abstract
              .replace(/<jats:[^>]+>/gi, '')
              .replace(/<\/jats:[^>]+>/gi, '')
              .replace(/<[^>]+>/g, '')
              .replace(/&amp;/g, '&')
              .replace(/&lt;/g, '<')
              .replace(/&gt;/g, '>')
              .replace(/&quot;/g, '"')
              .replace(/&#39;/g, "'")
              .trim();
          }
          const citations = Number(item['is-referenced-by-count'] || 0);

          return {
            id: doi || item.URL || Math.random().toString(36).substring(7),
            paperId: doi || item.URL || '',
            title: cleanHtmlText(cleanTitle) || 'Untitled Study',
            authors: authorsList,
            authorsString: authorsList.join(', '),
            journal: cleanHtmlText(journal),
            year: pubYear,
            pubDate: String(pubYear || 'n.d.'),
            publication_date: String(pubYear || ''),
            abstract: PER.sanitizeAbstract(cleanHtmlText(abstract)),
            abstract_summary: PER.sanitizeAbstract(cleanHtmlText(abstract)),
            citationCount: citations,
            citation_count: citations,
            doi: doi,
            pmid: '',
            pmcid: '',
            semantic_scholar_id: '',
            study_type: classifyStudyType(cleanTitle, abstract, [item.type]),
            studyType: classifyStudyType(cleanTitle, abstract, [item.type]),
            crossrefType: item.type || '',
            publication_type: item.type ? item.type.replace(/-/g, ' ') : 'Journal Article',
            pubType: [item.type || 'Journal Article'],
            source: 'crossref',
            sources: ['Crossref'],
            source_url: item.URL || (doi ? `https://doi.org/${doi}` : ''),
            full_text_url: doi ? `https://doi.org/${doi}` : '',
            user_status: 'keep',
            user_note: '',
            relevance_percentage: 0
          };
        });
      }
    } catch (directErr) {
      console.warn('Crossref direct client call failed:', directErr.message);
    }
  }

  return results.map(item => ({
    ...item,
    authors: Array.isArray(item.authors) ? item.authors : [item.authors || 'Unknown Authors'],
    study_type: classifyStudyType(item.title, item.abstract_summary || item.abstract, [item.openAlexType, item.crossrefType, ...(item.pubType || [])]),
    studyType: classifyStudyType(item.title, item.abstract_summary || item.abstract, [item.openAlexType, item.crossrefType, ...(item.pubType || [])]),
    user_status: 'keep',
    user_note: ''
  }));
}

async function fetchSemanticScholar(query, pageSize, yearFilter) {
  const currentYear = new Date().getFullYear();
  const fields = 'paperId,title,authors,year,abstract,venue,publicationVenue,journal,externalIds,openAccessPdf,citationCount,publicationTypes,fieldsOfStudy';

  let q = `query=${encodeURIComponent(cleanQueryKeywords(query))}&limit=${pageSize}&fields=${encodeURIComponent(fields)}`;
  if (yearFilter) q += `&year=${yearFilter}`;

  let json = null;
  let lastStatus = 200;

  // 1. Query strictly via serverless /api/s2 proxy (server holds credentials securely)
  try {
    const res = await fetch(`/api/s2?${q}`);
    lastStatus = res.status;
    if (res.ok) {
      const parsed = await res.json();
      if (!parsed.error && !parsed.message && Array.isArray(parsed.data)) {
        json = parsed;
      }
    }
  } catch (proxyErr) {
    console.warn('S2 proxy attempt failed:', proxyErr.message);
  }

  // 2. Fallback to OpenAlex and Crossref if Semantic Scholar failed, rate-limited (HTTP 429), or returned 0 hits
  if (!json || !Array.isArray(json.data) || json.data.length === 0) {
    console.warn(`Semantic Scholar query unavailable (HTTP ${lastStatus}). Triggering OpenAlex & Crossref fallback...`);
    const [openAlexPapers, crossrefPapers] = await Promise.all([
      fetchOpenAlex(query, pageSize, state.startYear || 2021).catch(err => {
        console.warn('OpenAlex fallback error:', err.message);
        return [];
      }),
      fetchCrossref(query, pageSize, state.startYear || 2021).catch(err => {
        console.warn('Crossref fallback error:', err.message);
        return [];
      })
    ]);

    const combinedFallback = [...openAlexPapers, ...crossrefPapers];
    const { unique } = deduplicatePapers(combinedFallback);

    if (unique.length > 0) {
      console.log(`✓ Resilient fallback successfully retrieved ${unique.length} studies (OpenAlex: ${openAlexPapers.length}, Crossref: ${crossrefPapers.length})!`);
      return unique;
    }
    return [];
  }

  const data = json.data || [];

  return data.map(item => {
    const authorList = parseAuthorsArray(item);
    return {
      // Canonical Section 7 Paper fields
      title: cleanHtmlText(item.title) || 'Untitled Study',
      authors: authorList,
      journal: PER.normaliseJournal(cleanHtmlText(item.venue || item.publicationVenue?.name || item.journal?.name || '')),
      publication_date: String(PER.normaliseYear(item.year) || ''),
      study_type: classifyStudyType(item.title, item.abstract, item.publicationTypes || []),
      publication_type: (Array.isArray(item.publicationTypes) && item.publicationTypes[0]) ? item.publicationTypes[0] : 'Journal Article',
      relevance_percentage: 0,
      abstract_summary: PER.sanitizeAbstract(cleanHtmlText(item.abstract || '')),
      doi: item.externalIds?.DOI || '',
      pmid: item.externalIds?.PubMed || '',
      pmcid: item.externalIds?.PubMedCentral || '',
      semantic_scholar_id: item.paperId || '',
      citation_count: Number(item.citationCount || 0),
      source_url: item.paperId ? `https://www.semanticscholar.org/paper/${item.paperId}` : '',
      full_text_url: (item.externalIds?.DOI ? `https://doi.org/${item.externalIds.DOI}` : '') || (item.openAccessPdf?.url || ''),
      user_status: 'keep',
      user_note: '',

      // Backwards-compatible aliases
      source: 's2',
      sources: ['Semantic Scholar'],
      id: item.paperId,
      paperId: item.paperId,
      authorsString: authorList.join(', '),
      pubDate: String(PER.normaliseYear(item.year) || 'n.d.'),
      year: PER.normaliseYear(item.year),
      abstract: PER.sanitizeAbstract(cleanHtmlText(item.abstract || '')),
      citationCount: Number(item.citationCount || 0),
      isOpenAccess: Boolean(item.openAccessPdf?.url),
      openAccessPdfUrl: item.openAccessPdf?.url || '',
      pubType: Array.isArray(item.publicationTypes) && item.publicationTypes.length > 0 ? item.publicationTypes : ['Journal Article'],
      studyType: classifyStudyType(item.title, item.abstract, item.publicationTypes || []),
      userStatus: 'keep',
      userNote: ''
    };
  });
}

function classifyStudyType(title = '', abstract = '', pubTypes = []) {
  // Audit D-06: shared classifier (public/evidence-rules.js); metadata first, reviews never labelled as trials.
  return window.PrepptEvidenceRules.classifyStudyDesign({ title, abstract, pubType: pubTypes });
}
function deduplicatePapers(rawPapers) {
  const pmidMap = new Map();
  const pmcidMap = new Map();
  const doiMap = new Map();
  const s2IdMap = new Map();
  const titleMap = new Map();
  const authorYearMap = new Map();
  const unique = [];

  for (const paper of rawPapers) {
    const normT = normalizeTitle(paper.title);
    const pmid = paper.pmid ? String(paper.pmid).trim() : '';
    const pmcid = paper.pmcid ? String(paper.pmcid).trim().toUpperCase() : '';
    const doi = paper.doi ? paper.doi.toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//, '').trim() : '';
    const s2Id = (paper.semantic_scholar_id || paper.paperId || '').trim();

    // Extract first author surname and publication year for author/year similarity
    let firstAuthorSurname = '';
    if (Array.isArray(paper.authors) && paper.authors.length > 0) {
      firstAuthorSurname = String(paper.authors[0]).split(/\s+/)[0].toLowerCase().replace(/[^a-z]/g, '');
    } else if (typeof paper.authors === 'string' && paper.authors) {
      firstAuthorSurname = paper.authors.split(/,\s*|;\s*|\s+/)[0].toLowerCase().replace(/[^a-z]/g, '');
    }
    const paperYear = paper.year || (paper.publication_date ? paper.publication_date.match(/\d{4}/)?.[0] : '');
    const authorYearKey = firstAuthorSurname && paperYear ? `${firstAuthorSurname}_${paperYear}` : '';

    let existing = null;
    if (doi && doiMap.has(doi)) existing = doiMap.get(doi);
    else if (pmid && pmidMap.has(pmid)) existing = pmidMap.get(pmid);
    else if (pmcid && pmcidMap.has(pmcid)) existing = pmcidMap.get(pmcid);
    else if (s2Id && s2IdMap.has(s2Id)) existing = s2IdMap.get(s2Id);
    else if (normT.length > 20 && titleMap.has(normT)) existing = titleMap.get(normT);
    else if (authorYearKey && authorYearMap.has(authorYearKey)) {
      // Check if titles share substantial token overlap
      const candidate = authorYearMap.get(authorYearKey);
      const candNorm = normalizeTitle(candidate.title);
      if (calculateTokenOverlap(normT, candNorm) > 0.65) {
        existing = candidate;
      }
    }

    if (existing) {
      const srcName = paper.source === 's2' ? 'Semantic Scholar' 
        : paper.source === 'openalex' ? 'OpenAlex' 
        : paper.source === 'crossref' ? 'Crossref' 
        : 'Europe PMC';
      if (!existing.sources.includes(srcName)) {
        existing.sources.push(srcName);
        existing.source = 'both';
      }
      if (!existing.pmid && pmid) existing.pmid = pmid;
      if (!existing.doi && doi) existing.doi = doi;
      if (!existing.pmcid && pmcid) existing.pmcid = pmcid;
      if (!existing.semantic_scholar_id && s2Id) existing.semantic_scholar_id = s2Id;
      if (paper.abstract && (!existing.abstract || paper.abstract.length > existing.abstract.length)) {
        existing.abstract = paper.abstract;
        existing.abstract_summary = paper.abstract;
      }
      if (paper.citationCount > existing.citationCount) {
        existing.citationCount = paper.citationCount;
        existing.citation_count = paper.citationCount;
      }
      if (paper.isOpenAccess) existing.isOpenAccess = true;
      if (paper.openAccessPdfUrl) existing.openAccessPdfUrl = paper.openAccessPdfUrl;
      continue;
    }

    unique.push(paper);
    if (doi) doiMap.set(doi, paper);
    if (pmid) pmidMap.set(pmid, paper);
    if (pmcid) pmcidMap.set(pmcid, paper);
    if (s2Id) s2IdMap.set(s2Id, paper);
    if (normT.length > 20) titleMap.set(normT, paper);
    if (authorYearKey) authorYearMap.set(authorYearKey, paper);
  }

  return { unique };
}

function calculateTokenOverlap(a, b) {
  if (!a || !b) return 0;
  const setA = new Set(a.split(/\s+/).filter(w => w.length > 2));
  const setB = new Set(b.split(/\s+/).filter(w => w.length > 2));
  if (setA.size === 0 || setB.size === 0) return 0;
  let matches = 0;
  for (const token of setA) {
    if (setB.has(token)) matches++;
  }
  return matches / Math.min(setA.size, setB.size);
}

/**
 * Relevance score 0–100 (audit D-05 / D-07), see public/evidence-rules.js:
 *  - up to 60 pts: coverage of every approved concept (title > abstract); a missing concept caps the score at 35
 *  - up to 20 pts: evidence design (RCT > SR/MA > guideline > cohort > ... > protocol)
 *  - up to 10 pts: citations (log scale); 5 pts abstract present; 5 pts found by more than one source
 *  - minus 30 pts when the paper's population contradicts the topic (e.g. HFrEF for an HFpEF topic)
 */
function computeRelevanceRanking(papers, topic, approvedKeywords) {
  const rules = window.PrepptEvidenceRules;
  const groups = (state.approvedStrategy && Array.isArray(state.approvedStrategy.conceptGroups) && state.approvedStrategy.conceptGroups.length)
    ? state.approvedStrategy.conceptGroups
    : rules.conceptGroupsFromKeywords(approvedKeywords);

  return papers.map(paper => {
    const r = rules.scorePaperRelevance(paper, groups, topic);
    paper.relevancePercentage = r.score;
    paper.relevance_percentage = r.score;
    paper.rankingScore = r.score;
    paper.relevanceReasons = r.reasons;
    paper.missingConcepts = r.missingConcepts;
    paper.populationMismatch = r.populationMismatch;
    return paper;
  }).sort((a, b) => b.rankingScore - a.rankingScore || (b.citationCount || 0) - (a.citationCount || 0));
}

// ==========================================
// STEP 6: PAPER REVIEW SCREEN
// ==========================================
function renderStep6ReviewScreen() {
  const section = document.getElementById('step-6-section');
  section.style.display = 'block';

  updateReviewMetrics();
  renderPaperCards();
}

function updateStatsPanel(papers) {
  const paperPool = Array.isArray(papers) && papers.length > 0 ? papers : (state.allPapers || []);
  const active = state.selectedPapers || [];
  const targetCount = state.targetPapers || 10;

  const europePmcCount = paperPool.filter(p => (p.sources || []).includes('Europe PMC') || p.source === 'epmc').length;
  const semanticScholarCount = paperPool.filter(p => (p.sources || []).includes('Semantic Scholar') || p.source === 's2').length;
  const bothSourcesCount = paperPool.filter(p => p.source === 'both' || (p.sources && p.sources.length > 1)).length;
  const totalCitations = paperPool.reduce((sum, p) => sum + (Number(p.citationCount || p.citation_count) || 0), 0);

  const curatedEl = document.getElementById('metric-curated');
  if (curatedEl) curatedEl.textContent = `${active.length} / ${targetCount}`;

  const pmcEl = document.getElementById('metric-pmc');
  if (pmcEl) pmcEl.textContent = String(europePmcCount);

  const s2El = document.getElementById('metric-s2');
  if (s2El) s2El.textContent = String(semanticScholarCount);

  const overlapEl = document.getElementById('metric-overlap');
  if (overlapEl) overlapEl.textContent = String(bothSourcesCount);

  const citEl = document.getElementById('metric-citations');
  if (citEl) citEl.textContent = totalCitations.toLocaleString();

  const selectedCountEl = document.getElementById('selected-papers-count');
  if (selectedCountEl) selectedCountEl.textContent = String(active.length);

  const targetBadgeEl = document.getElementById('target-papers-badge');
  if (targetBadgeEl) targetBadgeEl.textContent = String(targetCount);

  // Strict guard: disable Approve Selected Papers if selection is empty
  const approveBtn = document.getElementById('btn-approve-papers');
  if (approveBtn) {
    approveBtn.disabled = (active.length === 0);
    if (active.length === 0) {
      approveBtn.title = 'Please select at least 1 study before proceeding';
      approveBtn.style.opacity = '0.55';
      approveBtn.style.cursor = 'not-allowed';
    } else {
      approveBtn.title = `Approve ${active.length} selected study/studies for presentation synthesis`;
      approveBtn.style.opacity = '1';
      approveBtn.style.cursor = 'pointer';
    }
  }
}

function updateReviewMetrics() {
  updateStatsPanel(state.allPapers);
}

function getSourceFilters() {
  return {
    includeConference: Boolean(document.getElementById('filter-conference')?.checked),
    includePreprints: Boolean(document.getElementById('filter-preprints')?.checked),
    includeDatasetsTheses: Boolean(document.getElementById('filter-datasets-theses')?.checked),
    englishOnly: document.getElementById('filter-english-only') ? Boolean(document.getElementById('filter-english-only').checked) : true,
    includeLowAssurance: Boolean(document.getElementById('filter-low-assurance')?.checked)
  };
}

function applySourceFiltersAndSelection(reselectDefaults = true) {
  const filters = getSourceFilters();
  const { selected, eligible, excluded, reasonCounts } = window.PrepptRenderHelpers.selectDefaultPapers(
    state.allPapers || [],
    state.targetPapers || 10,
    filters
  );

  if (reselectDefaults) {
    state.selectedPapers = [...selected];
  } else {
    const eligibleIds = new Set(eligible.map(p => p.id));
    state.selectedPapers = (state.selectedPapers || []).filter(p => eligibleIds.has(p.id));
  }

  const shortfallAlert = document.getElementById('shortfall-alert');
  if (shortfallAlert) {
    if (eligible.length < state.targetPapers) {
      const reasonParts = Object.entries(reasonCounts).map(([r, c]) => `${c} ${r}`);
      const reasonSummary = reasonParts.length > 0 ? ` Excluded by filters: ${reasonParts.join(', ')}.` : '';
      shortfallAlert.style.display = 'block';
      shortfallAlert.innerHTML = `<strong>Literature Shortfall Notice:</strong> You requested a target of ${escapeHtml(state.targetPapers)} final papers, but only ${escapeHtml(eligible.length)} eligible studies were identified between ${escapeHtml(state.startYear)} and ${escapeHtml(new Date().getFullYear())}.${escapeHtml(reasonSummary)}`;
    } else {
      shortfallAlert.style.display = 'none';
    }
  }

  const excludedDetails = document.getElementById('excluded-papers-details');
  const excludedSummary = document.getElementById('excluded-papers-summary');
  const excludedList = document.getElementById('excluded-papers-list');
  if (excludedDetails && excludedSummary && excludedList) {
    if (excluded.length > 0) {
      excludedDetails.style.display = 'block';
      excludedSummary.textContent = `Excluded (${excluded.length})`;
      excludedList.innerHTML = '';
      excluded.forEach(({ paper, reason }) => {
        const row = document.createElement('div');
        row.className = 'excluded-paper-row';
        row.innerHTML = window.PrepptRenderHelpers.buildExcludedPaperRowHtml(paper, reason);
        excludedList.appendChild(row);
      });
      excludedList.querySelectorAll('.btn-include-anyway').forEach(btn => {
        btn.addEventListener('click', (e) => {
          const pid = e.currentTarget.dataset.id;
          const target = (state.allPapers || []).find(p => p.id === pid);
          if (target) {
            target.userIncludedAnyway = true;
            if (!state.selectedPapers.some(p => p.id === pid)) {
              state.selectedPapers.push(target);
            }
            applySourceFiltersAndSelection(false);
          }
        });
      });
    } else {
      excludedDetails.style.display = 'none';
      excludedList.innerHTML = '';
    }
  }

  updateReviewMetrics();
  renderPaperCards();
}

function renderPaperCards() {
  const container = document.getElementById('papers-list');

  const filterText = (document.getElementById('paper-search-filter')?.value || '').toLowerCase();
  const sortMode = document.getElementById('paper-sort-select')?.value || 'relevance';

  const filters = getSourceFilters();
  let papers = (state.allPapers || []).filter(p => !window.PrepptRenderHelpers.getPaperFilterExclusionReason(p, filters));

  if (filterText) {
    papers = papers.filter(p =>
      (p.title || '').toLowerCase().includes(filterText) ||
      (p.authors || '').toLowerCase().includes(filterText) ||
      (p.journal || '').toLowerCase().includes(filterText)
    );
  }

  if (sortMode === 'citations') {
    papers.sort((a, b) => (b.citationCount || 0) - (a.citationCount || 0));
  } else if (sortMode === 'year') {
    papers.sort((a, b) => (b.year || 0) - (a.year || 0));
  } else {
    papers.sort((a, b) => b.relevancePercentage - a.relevancePercentage);
  }

  // Smooth non-destructive sort when filter is empty
  const existingCardIds = new Set(Array.from(container.children).map(c => c.id));
  const canReorderOnly = !filterText && papers.length > 0 && papers.every(p => existingCardIds.has(`paper-card-${p.id}`));

  if (canReorderOnly && container.children.length === papers.length) {
    papers.forEach(p => {
      const el = document.getElementById(`paper-card-${p.id}`);
      if (el) container.appendChild(el);
    });
    return;
  }

  container.innerHTML = '';

  if (filterText) {
    papers = papers.filter(p =>
      (p.title || '').toLowerCase().includes(filterText) ||
      (p.authors || '').toLowerCase().includes(filterText) ||
      (p.journal || '').toLowerCase().includes(filterText)
    );
  }

  if (sortMode === 'citations') {
    papers.sort((a, b) => (b.citationCount || 0) - (a.citationCount || 0));
  } else if (sortMode === 'year') {
    papers.sort((a, b) => (b.year || 0) - (a.year || 0));
  } else {
    papers.sort((a, b) => b.relevancePercentage - a.relevancePercentage);
  }

  if (papers.length === 0) {
    container.innerHTML = '<div style="text-align:center; padding:30px; color:var(--text-muted);">No candidate papers remaining.</div>';
    return;
  }

  papers.forEach((paper, idx) => {
    const isSelected = state.selectedPapers.some(p => p.id === paper.id);

    const card = document.createElement('div');
    card.className = `paper-card ${paper.userStatus === 'essential' ? 'is-essential' : ''} ${paper.userStatus === 'background' ? 'is-background' : ''}`;
    card.id = `paper-card-${paper.id}`;

    card.innerHTML = window.PrepptRenderHelpers.buildPaperCardHtml(paper, idx, isSelected);

    container.appendChild(card);
  });

  // Attach Paper Action Handlers
  container.querySelectorAll('.btn-keep').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const pid = e.currentTarget.dataset.id;
      togglePaperSelection(pid);
    });
  });

  container.querySelectorAll('.btn-essential').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const pid = e.currentTarget.dataset.id;
      togglePaperStatus(pid, 'essential');
    });
  });

  container.querySelectorAll('.btn-background').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const pid = e.currentTarget.dataset.id;
      togglePaperStatus(pid, 'background');
    });
  });

  container.querySelectorAll('.btn-add-note').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const pid = e.currentTarget.dataset.id;
      promptUserNote(pid);
    });
  });

  container.querySelectorAll('.btn-remove-paper').forEach(btn => {
    btn.addEventListener('click', (e) => {
      const pid = e.currentTarget.dataset.id;
      permanentlyRemovePaper(pid);
    });
  });
}

function togglePaperSelection(paperId) {
  const paper = state.allPapers.find(p => p.id === paperId);
  if (!paper) return;

  const exists = state.selectedPapers.some(p => p.id === paperId);
  if (exists) {
    state.selectedPapers = state.selectedPapers.filter(p => p.id !== paperId);
    showToast(`Deselected: "${paper.title.substring(0, 30)}..."`);
  } else {
    state.selectedPapers.push(paper);
    showToast(`Added to presentation: "${paper.title.substring(0, 30)}..."`);
  }

  updateReviewMetrics();
  renderPaperCards();
  saveSession();
}

function togglePaperStatus(paperId, status) {
  const paper = state.allPapers.find(p => p.id === paperId);
  if (!paper) return;

  if (paper.userStatus === status) {
    paper.userStatus = 'normal';
    showToast(`Cleared ${status} tag.`);
  } else {
    paper.userStatus = status;
    // Auto-select if marked essential
    if (status === 'essential' && !state.selectedPapers.some(p => p.id === paperId)) {
      state.selectedPapers.push(paper);
    }
    showToast(`Marked as ${status}: "${paper.title.substring(0, 30)}..."`);
  }

  updateReviewMetrics();
  renderPaperCards();
  saveSession();
}

function toggleInlineNoteEditor(paperId) {
  const paper = state.allPapers.find(p => p.id === paperId);
  if (!paper) return;

  const card = document.getElementById(`paper-card-${paper.id}`);
  if (!card) return;

  const existingEditor = document.getElementById(`inline-note-editor-${paper.id}`);
  if (existingEditor) {
    existingEditor.remove();
    return;
  }

  const editor = document.createElement('div');
  editor.id = `inline-note-editor-${paper.id}`;
  editor.className = 'inline-note-editor';

  const currentNote = paper.userNote || '';

    const safePid = escapeHtml(paper.id);
    editor.innerHTML = `
    <div style="font-size:12px; font-weight:700; color:var(--accent); margin-bottom:6px;">
      📝 Clinical Note & Commentary
    </div>
    <textarea 
      class="inline-note-input" 
      id="note-textarea-${safePid}" 
      maxlength="500" 
      placeholder="Enter your clinical note or commentary for this paper (max 500 characters)..." 
      aria-label="Clinical note"
    >${escapeHtml(currentNote)}</textarea>
    <div style="display:flex; justify-content:space-between; align-items:center; margin-top:8px;">
      <span class="char-count" id="note-char-counter-${safePid}" style="font-size:12px; color:var(--muted);">${currentNote.length}/500</span>
      <div style="display:flex; gap:8px;">
        <button type="button" class="btn btn-secondary btn-cancel-inline-note" data-id="${safePid}" style="padding:4px 10px; font-size:12px; cursor:pointer;">Cancel</button>
        <button type="button" class="btn btn-primary btn-save-inline-note" data-id="${safePid}" style="padding:4px 12px; font-size:12px; background:var(--accent); color:#fff; border:none; border-radius:4px; font-weight:600; cursor:pointer;">Save Note</button>
      </div>
    </div>
  `;

  const actionsBar = card.querySelector('.paper-actions-bar');
  if (actionsBar) {
    card.insertBefore(editor, actionsBar);
  } else {
    card.appendChild(editor);
  }

  const textarea = document.getElementById(`note-textarea-${paper.id}`);
  const counter = document.getElementById(`note-char-counter-${paper.id}`);
  textarea.focus();

  textarea.addEventListener('input', () => {
    counter.textContent = `${textarea.value.length}/500`;
  });

  editor.querySelector('.btn-cancel-inline-note').addEventListener('click', () => {
    editor.remove();
  });

  editor.querySelector('.btn-save-inline-note').addEventListener('click', () => {
    const val = textarea.value.trim();
    paper.userNote = val;
    const selMatch = state.selectedPapers.find(p => p.id === paper.id);
    if (selMatch) selMatch.userNote = val;

    persistNotesToStorage();
    showToast(val ? 'Note saved.' : 'Note cleared.');
    renderPaperCards();
  });
}

function promptUserNote(paperId) {
  toggleInlineNoteEditor(paperId);
}

// Requirement: When the user clicks Remove, delete the paper from active selection permanently for current run.
// No removed-paper recovery list required.
function permanentlyRemovePaper(paperId) {
  const paper = state.allPapers.find(p => p.id === paperId);
  if (!paper) return;
  const titleSnip = paper.title.substring(0, 40);
  const index = state.allPapers.indexOf(paper);
  const wasSelected = state.selectedPapers.some(p => p.id === paperId);

  paper.user_status = 'removed';
  paper.userStatus = 'removed';
  state.projectRun.removed_papers.push(paper);
  state.allPapers = state.allPapers.filter(p => p.id !== paperId);
  state.selectedPapers = state.selectedPapers.filter(p => p.id !== paperId);

  // Keep the selection at the target with the next on-topic paper (audit D-23)
  const added = wasSelected ? backfillSelection() : null;

  updateReviewMetrics();
  renderPaperCards();
  saveSession();

  showUndoBar(
    `Removed "${titleSnip}…"${added ? `; added "${added.title.substring(0, 40)}…" to keep ${state.targetPapers} papers` : ''}.`,
    () => {
      state.projectRun.removed_papers = state.projectRun.removed_papers.filter(p => p.id !== paperId);
      paper.user_status = 'keep';
      paper.userStatus = 'keep';
      state.allPapers.splice(Math.min(index, state.allPapers.length), 0, paper);
      if (added) state.selectedPapers = state.selectedPapers.filter(p => p.id !== added.id);
      if (wasSelected) state.selectedPapers.push(paper);
      updateReviewMetrics();
      renderPaperCards();
      saveSession();
      showToast('Removal undone.');
    }
  );
}

// ==========================================
// STEP 7 & 8: SLIDE CONTENT GENERATION
// ==========================================
async function handleApproveSelectedPapers() {
  if (state.selectedPapers.length === 0) {
    showToast('Validation Error: Please select at least 1 study before generating the presentation deck.');
    return;
  }

  const btn = document.getElementById('btn-approve-papers');
  btn.disabled = true;
  btn.innerHTML = '<span>Synthesizing Presentation & Gaps...</span>';

  try {
    const res = await fetch('/api/synthesize', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: state.topic,
        shortTitle: state.shortTitle,
        papers: state.selectedPapers,
        targetPapers: state.targetPapers,
        startYear: state.startYear,
        audience: state.audience,
        slideCount: state.slideCount,
        density: state.density,
        visualStyle: state.visualStyle || 'Scientific pictorial',
        approvedKeywords: state.approvedKeywords,
        approvedStrategy: state.approvedStrategy
      })
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || `HTTP ${res.status}`);
    }

    state.deck = await res.json();
    if (state.projectRun) {
      state.projectRun.synthesis_plan = state.deck.synthesisPlan;
      state.projectRun.research_gaps = state.deck.researchGaps;
      state.projectRun.slides = state.deck.slides;
    }

    // Render Step 8 presentation studio
    document.getElementById('step-6-section').style.display = 'none';
    renderStep8DeckStudio();
    setStepNav(8);
    saveSession();
    document.getElementById('step-8-section').scrollIntoView({ behavior: 'smooth' });
    showToast('Evidence-based synthesis plan, research gaps, and presentation deck synthesized successfully!');
  } catch (err) {
    console.error('Synthesis error:', err);
    showToast(`Synthesis error: ${err.message}`);
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<span>Approve Selected Papers</span><span class="btn-icon">✓</span>';
  }
}

function renderStep8DeckStudio() {
  const section = document.getElementById('step-8-section');
  if (section) section.style.display = 'block';

  const deck = state.deck || {};
  const meta = deck.meta || {};
  const slides = deck.slides || [];

  // Update presentation title
  const topicTitleEl = document.getElementById('deck-topic-title');
  if (topicTitleEl) {
    topicTitleEl.textContent = `${deck.shortTitle || state.shortTitle || deck.topic || state.topic} — Slide Deck`;
  }

  // Update badges reflecting active run user parameters
  const audienceBadge = document.getElementById('deck-audience-badge');
  if (audienceBadge) {
    audienceBadge.textContent = `Audience: ${meta.audience || state.audience}`;
  }

  const densityBadge = document.getElementById('deck-density-badge');
  if (densityBadge) {
    densityBadge.textContent = `Density: ${meta.slideDensity || state.density}`;
  }

  const slideCountBadge = document.getElementById('deck-slide-count-badge');
  if (slideCountBadge) {
    slideCountBadge.textContent = `${slides.length || state.slideCount} Slides`;
  }

  const paperCountBadge = document.getElementById('deck-paper-count-badge');
  if (paperCountBadge) {
    paperCountBadge.textContent = `${state.selectedPapers?.length || meta.selectedPaperCount || 0} Evidence Papers`;
  }

  const engineBadge = document.getElementById('deck-engine-badge');
  if (engineBadge) {
    const engineName = deck.meta?.engine || state.deck?.meta?.engine || 'deterministic-extractive';
    if (engineName.startsWith('llm:')) {
      engineBadge.textContent = `Generated by: ${engineName}`;
      engineBadge.style.background = '#dcfce7';
      engineBadge.style.color = '#15803d';
    } else {
      engineBadge.textContent = 'Generated by: extractive engine (no LLM configured)';
      engineBadge.style.background = '#e0e7ff';
      engineBadge.style.color = '#3730a3';
    }
  }

  // Null-safe helper for spec pills
  const setElText = (id, text) => {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  };

  setElText('deck-presentation-title', `${deck.shortTitle || state.shortTitle} — Slide Deck`);
  setElText('spec-pill-ratio', `Ratio: ${slides[0]?.slideRatio || '16:9'}`);
  setElText('spec-pill-font', `Font: ${slides[0]?.font || 'Arial'}`);
  setElText('spec-pill-size', `Size: ${slides[0]?.fontSizeTarget || '12–14 pt'}`);
  setElText('spec-pill-density', `Density: ${meta.slideDensity || state.density} (${slides[0]?.textOccupancyTarget || '30–40%'})`);
  setElText('spec-pill-audience', `Audience: ${meta.audience || state.audience}`);
  setElText('spec-pill-duration', `Duration: 15-Minute Pacing (${slides.length || state.slideCount} slides)`);

  // Prompt 10: Concise Evidence-Based Synthesis Plan
  const plan = state.deck.synthesisPlan;
  const scopeEl = document.getElementById('synthesis-plan-scope');
  const themesContainer = document.getElementById('synthesis-themes-container');

  if (plan && scopeEl && themesContainer) {
    scopeEl.textContent = plan.objective || '';
    themesContainer.innerHTML = '';

    (plan.themes || []).forEach(theme => {
      const card = document.createElement('div');
      card.className = 'theme-card';
      card.innerHTML = `
        <div class="theme-title-bar">
          <span class="theme-title-text">${escapeHtml(theme.title)}</span>
          <span class="theme-scope-text">${escapeHtml(theme.scope || '')}</span>
        </div>
        <div class="theme-columns-split">
          <div class="theme-box theme-box-established">
            <div class="theme-box-label">
              <span>✓</span> Established Findings
            </div>
            <div>${escapeHtml(theme.establishedFindings)}</div>
          </div>
          <div class="theme-box theme-box-unresolved">
            <div class="theme-box-label">
              <span>⚠</span> Uncertain / Unresolved Areas
            </div>
            <div>${escapeHtml(theme.uncertainOrUnresolvedAreas)}</div>
          </div>
        </div>
      `;
      themesContainer.appendChild(card);
    });
  }

  // Prompt 10: Research Gaps & Unresolved Questions
  const gapsList = document.getElementById('gaps-list');
  if (gapsList) {
    gapsList.innerHTML = '';
    const gaps = (state.deck.structuredResearchGaps && state.deck.structuredResearchGaps.length > 0)
      ? state.deck.structuredResearchGaps
      : (state.deck.researchGaps || []);

    gaps.forEach((gap, idx) => {
      const li = document.createElement('li');
      li.style.marginBottom = '8px';
      if (typeof gap === 'object' && gap.domain) {
        li.innerHTML = `
          <strong>${escapeHtml(gap.domain)}:</strong> 
          <span style="color:#0f766e;">${escapeHtml(gap.establishedBaseline)}</span> 
          <span style="color:#b45309; font-weight:500;">${escapeHtml(gap.unresolvedQuestion)}</span>
        `;
      } else {
        li.textContent = String(gap);
      }
      gapsList.appendChild(li);
    });
  }

  // Presentation Outline
  const outlineChips = document.getElementById('outline-chips');
  outlineChips.innerHTML = '';
  (state.deck.outline || []).forEach(out => {
    const span = document.createElement('span');
    span.className = 'outline-chip';
    span.textContent = out;
    outlineChips.appendChild(span);
  });

  // Slide Navigator & Slides Display
  const navBar = document.getElementById('slide-nav-bar');
  const slidesContainer = document.getElementById('slides-container');

  navBar.innerHTML = '';
  slidesContainer.innerHTML = '';

  if (state.deck.selfCheck && (state.deck.selfCheck.status === 'error' || state.deck.selfCheck.status === 'failed')) {
    const notice = document.createElement('div');
    notice.id = 'self-check-warning-banner';
    notice.className = 'alert-box alert-warn';
    notice.style.marginBottom = '16px';

    const titleDiv = document.createElement('div');
    titleDiv.className = 'alert-title';
    const titleSpan = document.createElement('span');
    titleSpan.textContent = state.deck.selfCheck.status === 'failed'
      ? '⚠️ Quality Check Failed After Auto-Repair'
      : '⚠️ Quality Check Notice';
    titleDiv.appendChild(titleSpan);

    const reasonDiv = document.createElement('div');
    reasonDiv.className = 'alert-reason';
    if (state.deck.selfCheck.status === 'failed' && Array.isArray(state.deck.selfCheck.failures)) {
      const summaryP = document.createElement('p');
      summaryP.style.margin = '0 0 6px 0';
      summaryP.textContent = `${state.deck.selfCheck.failures.length} quality check(s) failed after repair. Review the issues below before exporting:`;
      reasonDiv.appendChild(summaryP);
      const ul = document.createElement('ul');
      ul.style.margin = '0';
      ul.style.paddingLeft = '18px';
      state.deck.selfCheck.failures.forEach(f => {
        const li = document.createElement('li');
        li.textContent = `${f.name || f.id}: ${f.details || 'Check failed'}`;
        ul.appendChild(li);
      });
      reasonDiv.appendChild(ul);
    } else {
      reasonDiv.textContent = state.deck.selfCheck.message || 'Internal quality check could not run; please review the deck manually.';
    }

    notice.appendChild(titleDiv);
    notice.appendChild(reasonDiv);
    slidesContainer.appendChild(notice);
  }

  state.deck.slides.forEach((slide, idx) => {
    // Navigation Pill with accessibility title
    const pill = document.createElement('button');
    pill.className = `slide-nav-tab ${idx === 0 ? 'active' : ''}`;
    pill.textContent = `Slide ${slide.slideNumber}: ${slide.title.substring(0, 18)}...`;
    pill.setAttribute('title', `Slide ${slide.slideNumber}: ${slide.title}`);
    pill.dataset.slideIndex = idx;
    pill.addEventListener('click', () => {
      navBar.querySelectorAll('.slide-nav-tab').forEach(t => t.classList.remove('active'));
      pill.classList.add('active');
      document.getElementById(`slide-card-${slide.slideNumber}`).scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
    navBar.appendChild(pill);

    // Slide Card displaying the exact 10 fields per Section 8:
    // 1. Slide number
    // 2. Slide title
    // 3. Slide objective
    // 4. Main message
    // 5. On-slide text (density compliant)
    // 6. Suggested visual type
    // 7. Detailed visual description
    // 8. Speaker notes
    // 9. Interactive question for audience
    // 10. Logical transition
    // Right lower corner footer: copyrights@Raouf Roshdy2025, Arial 9 pt
    const card = document.createElement('div');
    card.className = 'slide-card';
    card.id = `slide-card-${slide.slideNumber}`;

    card.innerHTML = window.PrepptRenderHelpers.buildSlideCardHtml(slide, state.deck.slides.length);

    slidesContainer.appendChild(card);
  });
  attachSlideEditors();

  // Attach keyboard navigation for slides (ArrowLeft / ArrowRight / 1-9)
  if (!window._slideNavKeydownAttached) {
    window._slideNavKeydownAttached = true;
    window.addEventListener('keydown', (e) => {
      const step8 = document.getElementById('step-8-section');
      if (!step8 || step8.style.display === 'none' || !state.deck?.slides?.length) return;
      if (['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;

      const tabs = Array.from(document.querySelectorAll('.slide-nav-tab'));
      if (!tabs.length) return;
      const activeIdx = tabs.findIndex(t => t.classList.contains('active'));

      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
        const nextIdx = (activeIdx + 1) % tabs.length;
        tabs[nextIdx].click();
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
        const prevIdx = (activeIdx - 1 + tabs.length) % tabs.length;
        tabs[prevIdx].click();
      } else if (e.key >= '1' && e.key <= '9') {
        const targetNum = parseInt(e.key, 10);
        if (targetNum <= tabs.length) {
          tabs[targetNum - 1].click();
        }
      }
    });
  }

  // Prompt 13: Run Pre-Export Checks before enabling Export to Word
  runPreExportValidation();
}

// ==========================================
// PRE-EXPORT VALIDATION GATE (Prompt 2 - B4)
// ==========================================
async function runPreExportValidation() {
  const exportBtn = document.getElementById('export-docx-btn');
  const badgeEl = document.getElementById('validation-overall-badge');
  const summaryEl = document.getElementById('validation-summary-line');
  const container = document.getElementById('validation-checklist-container');
  const warningsGate = document.getElementById('warnings-review-gate');
  const warningsCheckbox = document.getElementById('warnings-reviewed-checkbox');

  if (exportBtn) {
    exportBtn.disabled = true;
    exportBtn.style.opacity = '0.6';
    exportBtn.innerHTML = '<span>⏳ Running pre-export checks...</span>';
  }

  if (badgeEl) {
    badgeEl.textContent = 'Running pre-export checks...';
    badgeEl.style.background = '#e0f2fe';
    badgeEl.style.color = '#0369a1';
  }

  try {
    const res = await fetch('/api/validate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deck: state.deck,
        papers: state.selectedPapers,
        removedPapers: state.projectRun?.removed_papers || [],
        slideCount: state.slideCount,
        topic: state.topic
      })
    });

    if (!res.ok) {
      throw new Error(`Validation service responded with HTTP ${res.status}`);
    }

    const report = await res.json();
    state.validationReport = report;
    renderValidationChecklist(report);

    const hasFailures = (report.failedCount || 0) > 0;
    const hasWarnings = (report.warningCount || 0) > 0;

    if (summaryEl) {
      summaryEl.textContent = report.summary || (hasFailures ? `Export blocked: ${report.failedCount} check failed.` : `${report.passedCount || 0} passed · ${report.warningCount || 0} warnings · 0 failed`);
    }

    if (warningsGate) {
      warningsGate.style.display = hasWarnings ? 'block' : 'none';
      if (!hasWarnings && warningsCheckbox) {
        warningsCheckbox.checked = true;
      }
    }

    function updateExportButtonState() {
      if (!exportBtn) return;
      if (hasFailures) {
        exportBtn.disabled = true;
        exportBtn.setAttribute('aria-disabled', 'true');
        exportBtn.style.opacity = '1';
        exportBtn.style.background = '#64748b'; // grey: blocked is not a success state (audit D-31)
        exportBtn.innerHTML = '<span>⛔ Export blocked: fix the failed checks</span>';
      } else if (hasWarnings && warningsCheckbox && !warningsCheckbox.checked) {
        exportBtn.disabled = true;
        exportBtn.setAttribute('aria-disabled', 'true');
        exportBtn.style.opacity = '1';
        exportBtn.style.background = '#b45309';
        exportBtn.innerHTML = '<span>⚠️ Review warnings to enable export</span>';
      } else {
        exportBtn.disabled = false;
        exportBtn.removeAttribute('aria-disabled');
        exportBtn.style.opacity = '1';
        exportBtn.style.background = '#15803d';
        exportBtn.innerHTML = '<span class="btn-icon">📄</span><span>Export to Word</span>';
      }
    }

    if (warningsCheckbox) {
      warningsCheckbox.onchange = updateExportButtonState;
    }

    const existingBlockedBox = document.getElementById('export-blocked-details');
    if (existingBlockedBox) existingBlockedBox.remove();

    if (!hasFailures) {
      if (badgeEl) {
        badgeEl.textContent = report.summary || `${report.passedCount} passed · ${report.warningCount} warnings · 0 failed`;
        badgeEl.style.background = hasWarnings ? '#fef3c7' : '#dcfce7';
        badgeEl.style.color = hasWarnings ? '#92400e' : '#15803d';
      }
      updateExportButtonState();
    } else {
      if (badgeEl) {
        badgeEl.textContent = `Export blocked: ${report.failedCount} check failed`;
        badgeEl.style.background = '#fee2e2';
        badgeEl.style.color = '#991b1b';
      }
      updateExportButtonState();

      // Actionable Export-Blocked Panel (Prompt 3b)
      const blockedBox = document.createElement('div');
      blockedBox.id = 'export-blocked-details';
      blockedBox.className = 'alert-box alert-warn';
      blockedBox.style.marginTop = '12px';
      blockedBox.style.borderColor = '#ef4444';
      blockedBox.style.background = '#fef2f2';

      const bTitle = document.createElement('div');
      bTitle.className = 'alert-title';
      bTitle.style.color = '#991b1b';
      bTitle.textContent = `⚠️ Export Blocked (${report.failedCount} validation failure${report.failedCount === 1 ? '' : 's'})`;
      blockedBox.appendChild(bTitle);

      const bList = document.createElement('ul');
      bList.style.margin = '8px 0 12px 0';
      bList.style.paddingLeft = '20px';
      bList.style.color = '#7f1d1d';

      const failedChecks = (report.checks || []).filter(c => c.status === 'fail');
      failedChecks.forEach(fc => {
        const li = document.createElement('li');
        li.style.marginBottom = '6px';
        const slideMatch = (fc.details || '').match(/Slide\s+\d+/i);
        const slideLabel = slideMatch ? slideMatch[0] : 'Deck-wide';
        const strongEl = document.createElement('strong');
        strongEl.textContent = `[${slideLabel}] ${fc.name || fc.id}: `;
        const detailSpan = document.createElement('span');
        detailSpan.textContent = fc.details || 'Validation check failed.';
        li.appendChild(strongEl);
        li.appendChild(detailSpan);
        bList.appendChild(li);
      });
      blockedBox.appendChild(bList);

      const actionsRow = document.createElement('div');
      actionsRow.style.display = 'flex';
      actionsRow.style.gap = '10px';
      actionsRow.style.flexWrap = 'wrap';

      const regenBtn = document.createElement('button');
      regenBtn.type = 'button';
      regenBtn.className = 'btn btn-primary';
      regenBtn.textContent = 'Regenerate deck';
      regenBtn.addEventListener('click', () => {
        handleApproveSelectedPapers();
      });

      const backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'btn btn-secondary';
      backBtn.textContent = 'Back to papers';
      backBtn.addEventListener('click', () => {
        const s8 = document.getElementById('step-8-section');
        const s6 = document.getElementById('step-6-section');
        if (s8) s8.style.display = 'none';
        if (s6) s6.style.display = 'block';
        setStepNav(6);
        if (s6) s6.scrollIntoView({ behavior: 'smooth' });
      });

      actionsRow.appendChild(regenBtn);
      actionsRow.appendChild(backBtn);
      blockedBox.appendChild(actionsRow);

      if (container && container.parentNode) {
        container.parentNode.insertBefore(blockedBox, container.nextSibling);
      }

      if (report.errors && report.errors.length > 0) {
        showToast(`Validation Alert: ${report.errors[0]}`);
      }
    }
  } catch (err) {
    console.error('Validation error:', err);
    if (badgeEl) {
      badgeEl.textContent = 'Validation Check Error';
      badgeEl.style.background = '#fee2e2';
      badgeEl.style.color = '#991b1b';
    }
  }
}

function renderValidationChecklist(report) {
  const container = document.getElementById('validation-checklist-container');
  if (!container) return;

  container.innerHTML = '';
  (report.checks || []).forEach(check => {
    const item = document.createElement('div');
    const statusClass = check.status === 'fail' ? 'failed' : (check.status === 'warning' ? 'warning' : 'passed');
    const icon = check.status === 'fail' ? '✗' : (check.status === 'warning' ? '⚠️' : '✓');
    item.className = `validation-item ${statusClass}`;
    item.innerHTML = `
      <div class="val-item-icon">${icon}</div>
      <div class="val-item-content">
        <span class="val-item-title">${escapeHtml(check.name)}</span>
        <span class="val-item-detail">${escapeHtml(check.details)}</span>
      </div>
    `;
    container.appendChild(item);
  });
}

// ==========================================
// STEP 10: EXPORT TO WORD
// ==========================================
async function exportToWord() {
  if (!state.deck || !state.selectedPapers) {
    showToast('Please synthesize presentation deck first.');
    return;
  }

  // Export only after validation succeeds (Prompt 2 - B2)
  if (state.validationReport && !state.validationReport.isValid) {
    showToast('Cannot export: Pre-export checks must pass first.');
    return;
  }

  const exportBtn = document.getElementById('export-docx-btn');
  exportBtn.disabled = true;
  exportBtn.innerHTML = '<span>📄 Generating Word...</span>';

  try {
    const reviewedWarnings = document.getElementById('warnings-reviewed-checkbox')?.checked || false;
    const res = await fetch('/api/export-docx', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        topic: state.topic,
        deck: state.deck,
        papers: state.selectedPapers,
        meta: state.deck.meta,
        removedPapers: state.projectRun?.removed_papers || [],
        slideCount: state.slideCount,
        reviewedWarnings
      })
    });

    if (!res.ok) {
      const err = await res.json();
      throw new Error(err.error || `Export failed with HTTP ${res.status}`);
    }

    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const safeFilename = (state.deck.shortTitle || state.topic || 'presentation')
      .replace(/[^a-zA-Z0-9_-]/g, '_')
      .substring(0, 45);
    a.download = `Preppt_${safeFilename}.docx`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.URL.revokeObjectURL(url);

    showToast('Word document downloaded successfully!');
  } catch (err) {
    console.error('Word export error:', err);
    showToast(`Word export failed: ${err.message}`);
  } finally {
    exportBtn.disabled = false;
    exportBtn.innerHTML = '<span class="btn-icon">📄</span><span>Export to Word</span>';
  }
}

// ==========================================
// EVENT LISTENERS INITIALIZATION
// ==========================================

// ==========================================
// SESSION PERSISTENCE, UNDO & SLIDE EDITING (audit D-22, D-23, D-24)
// ==========================================
const PREPPT_SESSION_KEY = 'preppt:session:v1';

function saveSession() {
  try {
    const snapshot = {
      savedAt: new Date().toISOString(),
      step: state.currentStep,
      inputs: {
        topic: state.topic, shortTitle: state.shortTitle, targetPapers: state.targetPapers, startYear: state.startYear,
        audience: state.audience, slideCount: state.slideCount, density: state.density, visualStyle: state.visualStyle
      },
      keywordsText: ['kw-primary-input', 'kw-synonyms-input', 'kw-mesh-input'].map(id => document.getElementById(id)?.value || ''),
      strategyText: ['pmc-query-input', 's2-query-input'].map(id => document.getElementById(id)?.value || ''),
      approvedKeywords: state.approvedKeywords,
      approvedStrategy: state.approvedStrategy,
      allPapers: state.allPapers,
      selectedIds: (state.selectedPapers || []).map(p => p.id),
      removedPapers: state.projectRun.removed_papers || [],
      deck: state.deck
    };
    sessionStorage.setItem(PREPPT_SESSION_KEY, JSON.stringify(snapshot));
  } catch (e) {
    // storage may be full or blocked; the app keeps working without persistence
  }
}

function clearSession() {
  try { sessionStorage.removeItem(PREPPT_SESSION_KEY); } catch (e) { /* ignore */ }
}

function showOnlySection(id) {
  ['step-1-section', 'step-2-section', 'step-3-section', 'step-4-section', 'step-6-section', 'step-8-section'].forEach(sid => {
    const el = document.getElementById(sid);
    if (el) el.style.display = sid === id ? 'block' : 'none';
  });
}

function restoreSession(snap) {
  const i = snap.inputs || {};
  const setVal = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined && v !== null) el.value = v; };
  setVal('topic-input', i.topic); setVal('short-title-input', i.shortTitle); setVal('target-papers-input', i.targetPapers);
  setVal('start-year-input', i.startYear); setVal('audience-select', i.audience); setVal('slide-count-input', i.slideCount);
  setVal('density-select', i.density); setVal('visual-style-input', i.visualStyle);
  Object.assign(state, { topic: i.topic, shortTitle: i.shortTitle, targetPapers: i.targetPapers, startYear: i.startYear,
    audience: i.audience, slideCount: i.slideCount, density: i.density, visualStyle: i.visualStyle });
  ['kw-primary-input', 'kw-synonyms-input', 'kw-mesh-input'].forEach((id, k) => setVal(id, (snap.keywordsText || [])[k]));
  ['pmc-query-input', 's2-query-input'].forEach((id, k) => setVal(id, (snap.strategyText || [])[k]));
  if (snap.approvedKeywords) state.approvedKeywords = snap.approvedKeywords;
  if (snap.approvedStrategy) state.approvedStrategy = snap.approvedStrategy;
  if (Array.isArray(snap.allPapers)) {
    state.allPapers = snap.allPapers;
    const ids = new Set(snap.selectedIds || []);
    state.selectedPapers = snap.allPapers.filter(p => ids.has(p.id));
    state.projectRun.removed_papers = snap.removedPapers || [];
  }
  state.deck = snap.deck || null;

  if (state.deck) {
    showOnlySection('step-8-section');
    renderStep8DeckStudio();
    setStepNav(8);
  } else if (state.allPapers && state.allPapers.length) {
    showOnlySection('step-6-section');
    renderStep6ReviewScreen();
    setStepNav(6);
  } else if (snap.step === 3) {
    showOnlySection('step-3-section');
    setStepNav(3);
  } else if (snap.step === 2) {
    showOnlySection('step-2-section');
    setStepNav(2);
  }
  showToast('Previous session restored.');
}

function offerSessionRestore() {
  let snap = null;
  try { snap = JSON.parse(sessionStorage.getItem(PREPPT_SESSION_KEY) || 'null'); } catch (e) { snap = null; }
  if (!snap || !snap.inputs || !snap.inputs.topic) return;
  const bar = document.createElement('div');
  bar.id = 'session-restore-bar';
  bar.className = 'alert-box alert-info session-restore-bar';
  bar.setAttribute('role', 'region');
  bar.setAttribute('aria-label', 'Resume previous work');
  const when = new Date(snap.savedAt);
  const label = document.createElement('span');
  label.textContent = `Resume your previous work on "${snap.inputs.topic}" (saved ${when.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})?`;
  const resume = document.createElement('button');
  resume.type = 'button'; resume.className = 'primary'; resume.textContent = 'Resume';
  const fresh = document.createElement('button');
  fresh.type = 'button'; fresh.className = 'secondary'; fresh.textContent = 'Start over';
  resume.addEventListener('click', () => { bar.remove(); restoreSession(snap); });
  fresh.addEventListener('click', () => { bar.remove(); clearSession(); });
  bar.append(label, resume, fresh);
  const main = document.querySelector('main');
  if (main) main.insertBefore(bar, main.firstChild);
}

/** After a removal, keep the selection at the target by adding the next on-topic paper (audit D-23). */
function backfillSelection() {
  const target = state.targetPapers || 0;
  const selectedIds = new Set(state.selectedPapers.map(p => p.id));
  if (state.selectedPapers.length >= target) return null;
  const filters = getSourceFilters();
  const next = state.allPapers.find(p => !selectedIds.has(p.id) && (!p.missingConcepts || p.missingConcepts.length === 0) && !p.populationMismatch && p.study_type !== 'Study protocol' && !window.PrepptRenderHelpers.getPaperFilterExclusionReason(p, filters));
  if (next) state.selectedPapers.push(next);
  return next || null;
}

function showUndoBar(message, onUndo) {
  let bar = document.getElementById('undo-bar');
  if (bar) bar.remove();
  bar = document.createElement('div');
  bar.id = 'undo-bar';
  bar.className = 'undo-bar';
  bar.setAttribute('role', 'status');
  bar.setAttribute('aria-live', 'polite');
  const text = document.createElement('span');
  text.textContent = message;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'secondary';
  btn.textContent = 'Undo';
  btn.addEventListener('click', () => { bar.remove(); onUndo(); });
  bar.append(text, btn);
  document.body.appendChild(bar);
  setTimeout(() => { if (bar.isConnected) bar.remove(); }, 12000);
}

/** Inline editing of a slide's main message and on-slide text, followed by re-validation (audit D-24). */
function attachSlideEditors() {
  document.querySelectorAll('.btn-edit-slide').forEach(btn => {
    btn.addEventListener('click', () => {
      const num = Number(btn.dataset.slide);
      const slide = state.deck.slides.find(s => (s.slideNumber || s.slide_number) === num);
      const card = document.getElementById(`slide-card-${num}`);
      if (!slide || !card || card.querySelector('.slide-editor')) return;
      const editor = document.createElement('div');
      editor.className = 'slide-editor';
      const mmLabel = document.createElement('label');
      mmLabel.textContent = 'Main message';
      const mm = document.createElement('textarea');
      mm.className = 'form-textarea'; mm.rows = 2; mm.value = slide.main_message || slide.mainMessage || '';
      mmLabel.appendChild(mm);
      const txLabel = document.createElement('label');
      txLabel.textContent = 'On-slide text (one bullet per line)';
      const tx = document.createElement('textarea');
      tx.className = 'form-textarea'; tx.rows = 6;
      tx.value = String(slide.on_slide_text || slide.onSlideText || '').split('\n').map(l => l.replace(/^•\s*/, '')).join('\n');
      txLabel.appendChild(tx);
      const save = document.createElement('button');
      save.type = 'button'; save.className = 'primary'; save.textContent = 'Save and re-check';
      const cancel = document.createElement('button');
      cancel.type = 'button'; cancel.className = 'secondary'; cancel.textContent = 'Cancel';
      const row = document.createElement('div');
      row.className = 'slide-editor-actions';
      row.append(save, cancel);
      editor.append(mmLabel, txLabel, row);
      card.querySelector('.slide-body').prepend(editor);
      mm.focus();
      cancel.addEventListener('click', () => editor.remove());
      save.addEventListener('click', async () => {
        const lines = tx.value.split('\n').map(l => l.trim()).filter(Boolean);
        const oldData = Array.isArray(slide.bulletsData) ? slide.bulletsData : [];
        const bulletsData = lines.map(l => {
          const text = `• ${l}`;
          const same = oldData.find(b => b && String(b.text).replace(/^•\s*/, '') === l);
          return same ? { ...same, text } : { text, isFinding: false, userEdited: true };
        });
        const onSlide = bulletsData.map(b => b.text).join('\n');
        Object.assign(slide, {
          main_message: mm.value.trim(), mainMessage: mm.value.trim(),
          on_slide_text: onSlide, onSlideText: onSlide, bullets: bulletsData.map(b => b.text), bulletsData, userEdited: true
        });
        card.innerHTML = window.PrepptRenderHelpers.buildSlideCardHtml(slide, state.deck.slides.length);
        attachSlideEditors();
        saveSession();
        showToast(`Slide ${num} updated. Re-running pre-export checks…`);
        await runPreExportValidation();
      });
    });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  offerSessionRestore();

  // Visual-style radio group: roving tabindex and arrow keys (WAI-ARIA radio group pattern)
  const vsGroup = document.getElementById('visual-style-group');
  if (vsGroup) {
    const radios = () => Array.from(vsGroup.querySelectorAll('[role="radio"]'));
    const syncTabIndex = () => radios().forEach(r => r.setAttribute('tabindex', r.getAttribute('aria-checked') === 'true' ? '0' : '-1'));
    syncTabIndex();
    vsGroup.addEventListener('click', () => setTimeout(syncTabIndex, 0));
    vsGroup.addEventListener('keydown', e => {
      const list = radios();
      const i = list.indexOf(document.activeElement);
      if (i < 0) return;
      let next = null;
      if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = list[(i + 1) % list.length];
      if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = list[(i - 1 + list.length) % list.length];
      if (next) {
        e.preventDefault();
        next.click();
        next.focus();
        syncTabIndex();
      }
    });
  }
  // Step 1 Form
  const inputsForm = document.getElementById('inputs-form');
  inputsForm.addEventListener('submit', handleStep1Submit);

  // Restore notes from persistent storage
  restoreNotesFromStorage();

  // PPT Visuals Style Selector Buttons (with role=radio and aria-checked support)
  const visualBtns = document.querySelectorAll('.visual-style-btn');
  visualBtns.forEach(btn => {
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', btn.classList.contains('active') ? 'true' : 'false');
    btn.addEventListener('click', () => {
      visualBtns.forEach(b => {
        b.classList.remove('active');
        b.setAttribute('aria-checked', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-checked', 'true');
      const val = btn.dataset.value;
      const hiddenInput = document.getElementById('visual-style-input');
      if (hiddenInput) hiddenInput.value = val;
    });
  });

  // Numeric inputs: validate on change and explain the rule inline; never silently change the user's value
  const cy = new Date().getFullYear();
  const yearEl = document.getElementById('start-year-input');
  if (yearEl) yearEl.setAttribute('max', String(cy));
  [
    ['target-papers-input', v => /^\d+$/.test(v) && +v >= 3 && +v <= 50, 'Enter a whole number from 3 to 50.'],
    ['start-year-input', v => /^\d{4}$/.test(v) && +v >= 1900 && +v <= cy, `Enter a year from 1900 to ${cy}.`],
    ['slide-count-input', v => /^\d+$/.test(v) && +v >= 8 && +v <= 30, 'Enter a whole number from 8 to 30.']
  ].forEach(([id, ok, msg]) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('change', () => setFieldError(id, ok(el.value.trim()) ? '' : msg));
    el.addEventListener('input', () => { if (ok(el.value.trim())) setFieldError(id, ''); });
  });
  ['topic-input', 'short-title-input'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('input', () => { if (el.value.trim()) setFieldError(id, ''); });
  });

  // Quick Chips
  document.querySelectorAll('.quick-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      document.getElementById('topic-input').value = chip.dataset.topic;
      document.getElementById('short-title-input').value = chip.dataset.title;
    });
  });

  // Step 2 & 3 Nav Actions
  document.getElementById('btn-back-to-step1').addEventListener('click', () => {
    document.getElementById('step-2-section').style.display = 'none';
    document.getElementById('step-1-section').style.display = 'block';
    setStepNav(1);
    document.getElementById('step-1-section').scrollIntoView({ behavior: 'smooth' });
  });

  document.getElementById('btn-approve-keywords').addEventListener('click', handleApproveKeywords);

  document.getElementById('btn-back-to-step2').addEventListener('click', () => {
    document.getElementById('step-3-section').style.display = 'none';
    document.getElementById('step-2-section').style.display = 'block';
    setStepNav(2);
    document.getElementById('step-2-section').scrollIntoView({ behavior: 'smooth' });
  });

  document.getElementById('btn-approve-strategy').addEventListener('click', handleApproveStrategy);

  // Step 4 Zero Results Actions
  const retryBtn = document.getElementById('btn-retry-search');
  if (retryBtn) {
    retryBtn.addEventListener('click', () => {
      executeLiteratureRetrieval();
    });
  }
  const editStratZeroBtn = document.getElementById('btn-edit-strategy-from-zero');
  if (editStratZeroBtn) {
    editStratZeroBtn.addEventListener('click', () => {
      const step4El = document.getElementById('step-4-section');
      if (step4El) step4El.style.display = 'none';
      const step3El = document.getElementById('step-3-section');
      if (step3El) step3El.style.display = 'block';
      setStepNav(3);
      if (step3El) step3El.scrollIntoView({ behavior: 'smooth' });
    });
  }

  // Step 6 Actions
  document.getElementById('btn-approve-papers').addEventListener('click', handleApproveSelectedPapers);

  document.getElementById('btn-select-all').addEventListener('click', () => {
    const filters = getSourceFilters();
    state.selectedPapers = (state.allPapers || []).filter(p => !window.PrepptRenderHelpers.getPaperFilterExclusionReason(p, filters));
    updateReviewMetrics();
    renderPaperCards();
    showToast('Selected all eligible candidate papers.');
  });

  ['filter-conference', 'filter-preprints', 'filter-datasets-theses', 'filter-english-only', 'filter-low-assurance'].forEach(fid => {
    const el = document.getElementById(fid);
    if (el) {
      el.addEventListener('change', () => applySourceFiltersAndSelection(true));
    }
  });

  document.getElementById('btn-deselect-all').addEventListener('click', () => {
    state.selectedPapers = [];
    updateReviewMetrics();
    renderPaperCards();
    showToast('Deselected all papers.');
  });

  document.getElementById('paper-search-filter').addEventListener('input', () => {
    renderPaperCards();
  });

  document.getElementById('paper-sort-select').addEventListener('change', () => {
    renderPaperCards();
  });

  // Step 10 Export
  document.getElementById('export-docx-btn').addEventListener('click', exportToWord);

  // Modal Closures
  document.getElementById('modal-close-btn').addEventListener('click', () => {
    document.getElementById('abstract-modal').style.display = 'none';
  });
  document.getElementById('modal-dismiss-btn').addEventListener('click', () => {
    document.getElementById('abstract-modal').style.display = 'none';
  });
});
