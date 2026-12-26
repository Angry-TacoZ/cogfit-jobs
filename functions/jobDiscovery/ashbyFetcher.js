const { ashbyEndpoint, normalizeAshbyPayload } = require('./adapters/ashby');
const { createContentHash } = require('./normalizedJob');
const { cappedBoards } = require('./companyConfig');

// Deterministic anonymous server-side pull of public Ashby boards.
// The fetch is injected in tests so unit tests never touch the network.
// Each board fails in isolation: one bad board lands in errors[] with only
// its identifier and a safe message, and never blocks the other boards.
const DEFAULT_TIMEOUT_MS = 8000;
const MAX_JOBS_PER_BOARD = 100;
const MAX_RESPONSE_BYTES = 8000000;
const ASHBY_SOURCE_HOST = 'jobs.ashbyhq.com';

function safeErrorMessage(error) {
  const text = error instanceof Error ? error.message : String(error || 'Unknown error');
  return text.replace(/\s+/g, ' ').trim().slice(0, 200) || 'Unknown error';
}

async function readJsonWithCap(response, maxBytes) {
  if (!response.body || typeof response.body.getReader !== 'function') {
    try {
      return await response.json();
    } catch (error) {
      if (error?.name === 'AbortError') throw error;
      throw new Error('Ashby board returned invalid JSON', { cause: error });
    }
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      try {
        await reader.cancel?.();
      } catch {
        // Cancellation is best-effort; the size error below is the signal.
      }
      throw new Error('Ashby board response exceeded size limit');
    }
    chunks.push(value);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new Error('Ashby board returned invalid JSON');
  }
}

async function fetchBoard(board, fetchImpl, timeoutMs, maxResponseBytes) {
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
    const payload = await readJsonWithCap(response, maxResponseBytes);
    // Unlisted postings stay out of discovery even if the board lists them.
    const listedPayload = payload && Array.isArray(payload.jobs)
      ? {
          jobs: payload.jobs.filter((item) =>
            !item || typeof item !== 'object' || String(item.isListed).toLowerCase() !== 'false'
          )
        }
      : payload;
    const normalized = normalizeAshbyPayload(board, listedPayload);
    const warnings = normalized.warnings.map((warning) => `${board.companyIdentifier}: ${warning}`);
    const expectedHost = board.sourceHost || ASHBY_SOURCE_HOST;
    const ashbyJobs = [];
    for (const job of normalized.jobs) {
      let hostname = '';
      try {
        hostname = new URL(job.sourceUrl).hostname;
      } catch {
        hostname = '';
      }
      if (hostname !== expectedHost) {
        warnings.push(`${board.companyIdentifier}: skipped job with non-Ashby source URL`);
        continue;
      }
      let rewroteApplyUrl = false;
      try {
        const applyHost = new URL(job.applyUrl).hostname;
        if (applyHost && applyHost !== expectedHost && job.applyUrl !== job.sourceUrl) {
          job.applyUrl = job.sourceUrl;
          rewroteApplyUrl = true;
        }
      } catch {
        job.applyUrl = job.sourceUrl;
        rewroteApplyUrl = true;
      }
      if (rewroteApplyUrl) {
        job.contentHash = createContentHash(job);
      }
      ashbyJobs.push(job);
    }
    if (ashbyJobs.length > MAX_JOBS_PER_BOARD) {
      warnings.push(`${board.companyIdentifier}: only first ${MAX_JOBS_PER_BOARD} jobs kept`);
    }
    return {
      jobs: ashbyJobs.slice(0, MAX_JOBS_PER_BOARD),
      warnings
    };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchAshbyBoards({
  boards,
  fetchImpl = globalThis.fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxResponseBytes = MAX_RESPONSE_BYTES
} = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('fetchAshbyBoards requires a fetch implementation');
  }
  const boardList = cappedBoards(boards);
  const warnings = [];
  if (Array.isArray(boards) && boards.length > boardList.length) {
    warnings.push('Board list capped at 5 boards');
  }

  // Promise.all preserves board order in the results regardless of which
  // board answers first, so the flattened job order stays deterministic.
  const results = await Promise.all(boardList.map(async (board) => {
    try {
      const { jobs, warnings: boardWarnings } = await fetchBoard(board, fetchImpl, timeoutMs, maxResponseBytes);
      return { board, jobs, warnings: boardWarnings, error: null };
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

module.exports = { DEFAULT_TIMEOUT_MS, MAX_JOBS_PER_BOARD, MAX_RESPONSE_BYTES, fetchAshbyBoards };
