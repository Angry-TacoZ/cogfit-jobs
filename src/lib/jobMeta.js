const TITLE_KEYWORDS = /\b(?:engineer|developer|manager|designer|analyst|specialist|lead|scientist|consultant|coordinator|administrator|technician|writer|strategist|architect|director|associate|principal|staff|senior|junior|software|platform|data|support|sales|operations|product|marketing|customer|quality|program|project|business|security|cloud|recruiter|teacher|nurse|chef|driver|representative|agent)\b|human resources/i;

const BOILERPLATE_TEXT = /(cookies?|privacy policy|terms of (?:use|service)|sign in|log in|subscribe|share this|apply now|job description|job details|search results|posted (?:\d|today|yesterday)|\d+\s+(?:days?|hours?) ago)/i;

const BOILERPLATE_EXACT = new Set([
  'jobs',
  'job',
  'careers',
  'career',
  'home',
  'search',
  'menu',
  'filter',
  'sort by',
  'apply',
  'description',
  'location',
  'salary',
  'benefits',
  'qualifications',
  'responsibilities',
  'requirements',
  'about us',
  'about the role',
  'about the company',
  'hiring now'
]);

const SALARY_TEXT = /\$\s*\d|salary|per hour|per year|per annum/i;

function cleanLine(line) {
  return String(line || '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^#{1,6}\s*/, '')
    .replace(/^[-•*]\s+/, '')
    .replace(/^["'`]+|["'`]+$/g, '')
    .trim();
}

function cleanValue(value) {
  return cleanLine(value).replace(/\.+$/, '').trim();
}

function wordCount(text) {
  return text.split(/\s+/).filter(Boolean).length;
}

function isBoilerplate(text) {
  const key = text.toLowerCase().replace(/[:.]+$/, '').trim();
  return BOILERPLATE_EXACT.has(key) || BOILERPLATE_TEXT.test(text) || /^back to\b/i.test(text);
}

function isLocationOnly(text) {
  return (
    /^(remote|hybrid|on-?site|onsite)(?:\s*[-–—·|].*)?$/i.test(text) ||
    /^[A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,3},\s*(?:[A-Z]{2}|[A-Z][a-z]+)$/.test(text) ||
    /^(united states|usa|u\.s\.a\.?)$/i.test(text)
  );
}

function isTitleCandidate(text) {
  const candidate = cleanLine(text);
  return (
    candidate.length >= 3 &&
    candidate.length <= 90 &&
    wordCount(candidate) <= 12 &&
    !candidate.endsWith('.') &&
    !/https?:\/\/|www\./i.test(candidate) &&
    !isBoilerplate(candidate) &&
    !isLocationOnly(candidate) &&
    !SALARY_TEXT.test(candidate)
  );
}

function isCompanyCandidate(text) {
  const candidate = cleanLine(text);
  return (
    candidate.length >= 2 &&
    candidate.length <= 80 &&
    wordCount(candidate) <= 6 &&
    !candidate.endsWith('.') &&
    /^[A-Z]/.test(candidate) &&
    !/https?:\/\/|www\./i.test(candidate) &&
    !isBoilerplate(candidate) &&
    !isLocationOnly(candidate) &&
    !SALARY_TEXT.test(candidate)
  );
}

function scoreTitleCandidate(text) {
  let score = 0;
  if (TITLE_KEYWORDS.test(text)) score += 3;
  if (/^[A-Z]/.test(text)) score += 1;
  if (wordCount(text) <= 6) score += 1;
  if (wordCount(text) <= 3) score += 1;
  return score;
}

const TITLE_LABEL = /^(?:(?:job\s+)?title|role|position)\s*:\s*(.+)$/i;
const COMPANY_LABEL = /^(?:company(?:\s+name)?|employer|organization|organisation)\s*:\s*(.+)$/i;

function findLabeled(lines, pattern) {
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(pattern);
    if (!match) continue;
    const value = cleanValue(match[1]);
    if (value) return { value, index };
  }
  return null;
}

function findSplitTitle(lines) {
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(/^(.+?)\s+(?:at|[-–—|·])\s+(.+)$/i);
    if (!match) continue;
    const title = cleanValue(match[1]);
    const company = cleanValue(match[2]);
    if (wordCount(title) >= 2 && isTitleCandidate(title) && isCompanyCandidate(company)) {
      return { title, company, index };
    }
  }
  return null;
}

function cleanHiringTitle(raw) {
  const cut = raw.split(/\s+(?:to\s+|for our\s+|for the\s+|in our\s+|today\b|now\b)/i)[0];
  const title = cleanValue(cut);
  return isTitleCandidate(title) ? title : '';
}

function findHiringTitle(lines) {
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const companyMatch = line.match(/^(.+?)\s+is hiring\s+(?:a|an|the)\s+(.+)$/i);
    if (companyMatch) {
      const company = cleanValue(companyMatch[1]);
      const title = cleanHiringTitle(companyMatch[2]);
      if (title && wordCount(company) <= 4 && isCompanyCandidate(company)) {
        return { title, company, index };
      }
      continue;
    }
    const bareMatch =
      line.match(/^(?:we(?:'re| are|’re))\s+hiring\s+(?:a|an|for)\s+(.+)$/i) ||
      line.match(/^hiring\s+(?:a|an)\s+(.+)$/i);
    if (bareMatch) {
      const title = cleanHiringTitle(bareMatch[1]);
      if (title) return { title, company: '', index };
    }
  }
  return null;
}

function findAtCompany(lines) {
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(/^at\s+(.+)$/i);
    if (!match) continue;
    const company = cleanValue(match[1]);
    if (isCompanyCandidate(company)) return { company, index };
  }
  return null;
}

function findFallbackTitle(lines) {
  let best = null;
  lines.forEach((line, index) => {
    if (!isTitleCandidate(line)) return;
    const score = scoreTitleCandidate(line);
    if (!best || score > best.score) {
      best = { title: cleanValue(line), index, score };
    }
  });
  return best;
}

function findCompanyAfterTitle(lines, titleIndex) {
  if (titleIndex < 0) return '';
  const lastIndex = Math.min(titleIndex + 3, lines.length - 1);
  for (let index = titleIndex + 1; index <= lastIndex; index += 1) {
    if (isCompanyCandidate(lines[index])) return cleanValue(lines[index]);
  }
  return '';
}

export function inferJobMeta(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map(cleanLine)
    .filter(Boolean);
  const headLines = lines.slice(0, 40);
  const firstLines = lines.slice(0, 10);

  const labeledTitle = findLabeled(headLines, TITLE_LABEL);
  const labeledCompany = findLabeled(headLines, COMPANY_LABEL);
  const splitTitle = findSplitTitle(firstLines);
  const hiringTitle = findHiringTitle(firstLines);
  const fallbackTitle = findFallbackTitle(firstLines);

  const titleSource = labeledTitle || splitTitle || hiringTitle || fallbackTitle;
  const title = titleSource?.value || titleSource?.title || '';
  const titleIndex = titleSource?.index ?? -1;

  const company =
    labeledCompany?.value ||
    splitTitle?.company ||
    hiringTitle?.company ||
    findAtCompany(firstLines)?.company ||
    findCompanyAfterTitle(lines, titleIndex) ||
    '';

  return {
    title: title.slice(0, 160) || 'Pasted job ad',
    company: company.slice(0, 160) || 'Unknown company'
  };
}

const LABEL_TITLE_MAX_LENGTH = 80;

function cleanLabelPart(value) {
  return String(value || '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '')
    .trim();
}

function truncateLabelPart(text, maxLength) {
  if (text.length <= maxLength) return text;
  const cut = text.slice(0, maxLength);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > 0 ? cut.slice(0, lastSpace) : cut).trim()}\u2026`;
}

export function formatEvaluationLabel(evaluation) {
  let title = cleanLabelPart(evaluation?.jobTitle);
  const company = cleanLabelPart(evaluation?.company) || 'Unknown company';

  if (title.toLowerCase().endsWith(` at ${company.toLowerCase()}`)) {
    title = title.slice(0, title.length - company.length - 4).trim();
  }
  title = truncateLabelPart(title, LABEL_TITLE_MAX_LENGTH) || 'Untitled role';

  const base = `${title} at ${company}`;
  const createdTime = Date.parse(evaluation?.createdAt || '');
  if (!Number.isFinite(createdTime)) return base;

  const dateText = new Date(createdTime).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  });
  return `${base} - ${dateText}`;
}
