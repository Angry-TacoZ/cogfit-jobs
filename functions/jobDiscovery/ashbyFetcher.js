const { ashbyEndpoint, normalizeAshbyPayload } = require('./adapters/ashby');
const { cappedBoards } = require('./companyConfig');

// Deterministic anonymous server-side pull of public Ashby boards.
// The fetch is injected in tests so unit tests never touch the network.
// Each board fails in isolation: one bad board lands in errors[] with only
// its identifier and a safe message, and never blocks the other boards.
const DEFAULT_TIMEOUT_MS = 8000;
const MAX_JOBS_PER_BOARD = 100;

function safeErrorMessage(error) {
  const text = error instanceof Error ? error.message : String(error || 'Unknown error');
  return text.replace(/\s+/g, ' ').trim().slice(0, 200) || 'Unknown error';
}

async function fetchBoard(board, fetchImpl, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(ashbyEndpoint(board.companyIdentifier), {
      signal: controller.signal,
      headers: { Accept: 'application/json' }
    });
    if (!response || response.ok !== true) {
      const status = response && typeof response.status === 'number' ? response.status : 'unknown';
      throw new Error(`Ashby board returned HTTP ${status}`);
    }
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new Error('Ashby board returned invalid JSON');
    }
    // Unlisted postings stay out of discovery even if the board lists them.
    const listedPayload = payload && Array.isArray(payload.jobs)
      ? { jobs: payload.jobs.filter((item) => !item || typeof item !== 'object' || item.isListed !== false) }
      : payload;
    const normalized = normalizeAshbyPayload(board, listedPayload);
    return {
      jobs: normalized.jobs.slice(0, MAX_JOBS_PER_BOARD),
      warnings: normalized.warnings.map((warning) => `${board.companyIdentifier}: ${warning}`)
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAshbyBoards({ boards, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('fetchAshbyBoards requires a fetch implementation');
  }
  const boardList = cappedBoards(boards);

  // Promise.all preserves board order in the results regardless of which
  // board answers first, so the flattened job order stays deterministic.
  const results = await Promise.all(boardList.map(async (board) => {
    try {
      const { jobs, warnings } = await fetchBoard(board, fetchImpl, timeoutMs);
      return { board, jobs, warnings, error: null };
    } catch (error) {
      if (error && error.name === 'AbortError') {
        return {
          board,
          jobs: [],
          warnings: [],
          error: { companyIdentifier: board.companyIdentifier, message: 'Ashby board request timed out' }
        };
      }
      return {
        board,
        jobs: [],
        warnings: [],
        error: { companyIdentifier: board.companyIdentifier, message: safeErrorMessage(error) }
      };
    }
  }));

  const jobs = [];
  const errors = [];
  const warnings = [];
  const seenIds = new Set();
  const seenUrls = new Set();
  for (const result of results) {
    if (result.error) errors.push(result.error);
    warnings.push(...result.warnings);
    for (const job of result.jobs) {
      if (seenIds.has(job.externalJobId) || seenUrls.has(job.sourceUrl)) continue;
      seenIds.add(job.externalJobId);
      seenUrls.add(job.sourceUrl);
      jobs.push(job);
    }
  }

  return { jobs, errors, warnings };
}

module.exports = { DEFAULT_TIMEOUT_MS, MAX_JOBS_PER_BOARD, fetchAshbyBoards };
