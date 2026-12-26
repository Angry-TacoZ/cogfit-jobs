// Server-side mirror of src/lib/jobMeta.js (CommonJS). Keep inference logic in sync;
// src/lib/serverJobMeta.test.js checks that both implementations agree.
const TITLE_KEYWORDS = /\b(?:engineer|developer|manager|designer|analyst|specialist|lead|scientist|consultant|coordinator|administrator|technician|writer|strategist|architect|director|associate|principal|staff|senior|junior|software|platform|data|support|sales|operations|product|marketing|customer|quality|program|project|business|security|cloud|recruiter|teacher|nurse|chef|driver|representative|agent|auditor|researcher|barista|pharmacist|electrician|accountant|cook|cashier|clerk|mechanic|plumber|therapist|counselor|librarian|paralegal|bookkeeper|receptionist|hygienist|custodian|janitor|salesperson|broker)\b|human resources/i;

const BOILERPLATE_TEXT = /(cookies?|cookie preferences|do not sell|your privacy|privacy (?:policy|choices)|terms of (?:use|service)|sign in|log in|subscribe|share this|apply now|job description|job details|search results|posted (?:\d|today|yesterday)|\d+\s+(?:days?|hours?) ago)/i;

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
  'about the job',
  'hiring now',
  'company',
  'employer',
  'search jobs'
]);

const SALARY_TEXT = /\$\s*\d|salary|per hour|per year|per annum/i;

const EMPLOYMENT_OR_LOCATION_EXACT = new Set([
  'full-time',
  'part-time',
  'full time',
  'part time',
  'remote',
  'hybrid',
  'on-site',
  'onsite',
  'remote (us)',
  'remote (usa)',
  'remote-first',
  'remote first',
  'contract',
  'temporary',
  'temp',
  'permanent',
  'internship',
  'intern',
  'entry level',
  'entry-level'
]);

const GENERIC_COMPANY_EXACT = new Set([
  'our team',
  'the team',
  'our company',
  'the company',
  'our growing team',
  'our group',
  'the group'
]);

const COMPANY_CONNECTORS = new Set(['of', 'the', 'and', '&', 'for', 'de']);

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

function isEmploymentOrLocation(text) {
  const key = text.toLowerCase().replace(/\s+/g, ' ').trim();
  return EMPLOYMENT_OR_LOCATION_EXACT.has(key) || GENERIC_COMPANY_EXACT.has(key);
}

function isLocationOnly(text) {
  return (
    /^(remote|hybrid|on-?site|onsite)(?:\s*\(.*\))?(?:\s*[-–—·|].*)?$/i.test(text) ||
    /^[A-Z][A-Za-z.'-]+(?:\s+[A-Z][A-Za-z.'-]+){0,3},\s*(?:[A-Z]{2}|[A-Z][a-z]+)(?:\s+[A-Z][A-Za-z.'-]+){0,2}(?:\s+[-–—·|].*)?$/.test(text) ||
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
  if (candidate.length < 2 || candidate.length > 80 || wordCount(candidate) > 6) return false;
  if (candidate.endsWith('.')) return false;
  if (isBoilerplate(candidate) || isLocationOnly(candidate) || isEmploymentOrLocation(candidate)) return false;
  if (/https?:\/\/|www\./i.test(candidate) || SALARY_TEXT.test(candidate)) return false;

  const words = candidate.split(/\s+/);
  if (words.length === 1) {
    return !/^(us|our|the|it|its|this|that)$/i.test(candidate);
  }
  return words.every((word) =>
    /^[A-Z][A-Za-z0-9.'-]*$/.test(word) ||
    /^[A-Za-z]*\d[A-Za-z0-9.'-]*$/.test(word) ||
    /^[A-Z0-9]{2,}$/.test(word) ||
    COMPANY_CONNECTORS.has(word.toLowerCase())
  );
}

function isLabeledCompanyValue(text) {
  const candidate = cleanLine(text);
  if (candidate.length < 2 || candidate.length > 80 || wordCount(candidate) > 6) return false;
  if (candidate.endsWith('.')) return false;
  if (isBoilerplate(candidate) || isLocationOnly(candidate) || isEmploymentOrLocation(candidate)) return false;
  return !/https?:\/\/|www\./i.test(candidate) && !SALARY_TEXT.test(candidate);
}

function isLabeledTitleValue(text) {
  const candidate = cleanLine(text);
  return (
    candidate.length >= 3 &&
    candidate.length <= 90 &&
    wordCount(candidate) <= 12 &&
    !/https?:\/\/|www\./i.test(candidate)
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

const TITLE_LABEL = /^(?:job\s+title|position\s+title|title|role|position)(?:\s*:\s*|\s+[-–—]\s+)(.+)$/i;
const COMPANY_LABEL = /^(?:company(?:\s+name)?|employer(?:\s+name)?|organization|organisation)(?:\s*:\s*|\s+[-–—]\s+)(.+)$/i;
const LATER_JOBS_HEADER = /^(similar jobs|related jobs|more jobs|other openings|you may also like)\b/i;

function findLabeled(lines, pattern, isValidValue) {
  for (let index = 0; index < lines.length; index += 1) {
    if (LATER_JOBS_HEADER.test(lines[index])) break;
    const match = lines[index].match(pattern);
    if (!match) continue;
    const value = cleanValue(match[1]);
    if (value && isValidValue(value)) return { value, index };
  }
  return null;
}

const TAGLINE_LEAD = /^(join|grow|come|become|work|help|make|start|find|discover|partner|build|let|ready|looking|seeking|turn|drive|shape|about)\b/i;

function isTaglineTitle(text) {
  return TAGLINE_LEAD.test(text) || /\b(your|you|our|us)\b/i.test(text);
}

function isLabelLikeTitle(text) {
  return (
    /^(?:job\s+title|position\s+title|title|role|position|company|employer)\s*[:\-–—]?$/i.test(text) ||
    text.endsWith(':')
  );
}

function findSplitTitle(lines) {
  for (let index = 0; index < lines.length; index += 1) {
    const match = lines[index].match(/^(.+?)\s+(?:at|[-–—|·])\s+(.+)$/i);
    if (!match) continue;
    const title = cleanValue(match[1]);
    const company = cleanValue(match[2]);
    if (isTaglineTitle(title) || isLabelLikeTitle(title)) continue;
    if (!isTitleCandidate(title)) continue;
    const strongEnough = scoreTitleCandidate(title) >= 4 || (index === 0 && wordCount(title) <= 5);
    if (!strongEnough) continue;
    return { title, company: isCompanyCandidate(company) ? company : '', index };
  }
  return null;
}

function splitHiringCut(raw) {
  let cutIndex = raw.length;
  const toPattern = /\s+to\s+/gi;
  let match;
  while ((match = toPattern.exec(raw)) !== null) {
    const nextChar = raw[toPattern.lastIndex];
    if (nextChar && nextChar >= 'a' && nextChar <= 'z') {
      cutIndex = Math.min(cutIndex, match.index);
      break;
    }
  }
  const markerIndex = raw.search(/\s+(?:for our\s+|for the\s+|in our\s+|today\b|now\b)/i);
  if (markerIndex >= 0) cutIndex = Math.min(cutIndex, markerIndex);
  return raw.slice(0, cutIndex);
}

function cleanHiringTitle(raw) {
  let cut = splitHiringCut(raw);
  const sentenceIndex = cut.search(/\.\s+[A-Z]/);
  if (sentenceIndex > 0) {
    const before = cut.slice(0, sentenceIndex);
    if (!/\b(?:Sr|Dr|Mr|Mrs|Ms|Jr|St|U\.S|U\.A)$/i.test(before)) {
      cut = before;
    }
  }
  const title = cleanValue(cut).replace(/^(?:a|an|the)\s+/i, '');
  return isTitleCandidate(title) ? title : '';
}

function findHiringTitle(lines) {
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const companyMatch = line.match(/^(.+?)\s+is hiring\s+(?:a|an|the)\s+(.+)$/i);
    if (companyMatch) {
      const company = cleanValue(companyMatch[1]);
      const title = cleanHiringTitle(companyMatch[2]);
      if (title) {
        const genericSubject =
          /^(our|the|this|that|we)\b/i.test(company) ||
          GENERIC_COMPANY_EXACT.has(company.toLowerCase());
        if (!genericSubject && wordCount(company) <= 4 && isCompanyCandidate(company)) {
          return { title, company, index };
        }
        return { title, company: '', index };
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

function stripTitleAnnotations(line) {
  return line
    .replace(/^(?:job description|job details|posted today|posted|job title|title|role|position|company)\s*[:\-–—]\s*/i, '')
    .replace(/\s*\((?:[^)]*\$[^)]*|[^)]*\bsalary\b[^)]*)\)\s*$/i, '')
    .trim();
}

function findFallbackTitle(lines) {
  let best = null;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (LATER_JOBS_HEADER.test(line)) break;
    const candidate = stripTitleAnnotations(line);
    if (!isTitleCandidate(candidate)) continue;
    const score = scoreTitleCandidate(candidate);
    const winsTie =
      best &&
      score === best.score &&
      /^[A-Z]/.test(candidate) &&
      TITLE_KEYWORDS.test(candidate) &&
      !TITLE_KEYWORDS.test(best.title);
    if (!best || score > best.score || winsTie) {
      best = { title: cleanValue(candidate), index, score };
    }
  }
  return best;
}

function findCompanyBeforeTitle(lines, titleIndex) {
  if (titleIndex <= 0) return '';
  const firstIndex = Math.max(0, titleIndex - 5);
  for (let index = titleIndex - 1; index >= firstIndex; index -= 1) {
    const aboutMatch = lines[index].match(/^about\s+(.+)$/i);
    const candidate = cleanValue(aboutMatch ? aboutMatch[1] : lines[index]);
    if (candidate && !isTaglineTitle(candidate) && isCompanyCandidate(candidate)) return candidate;
  }
  return '';
}

function findOpenerCompany(lines) {
  for (const line of lines.slice(0, 5)) {
    if (/^about\b/i.test(line)) {
      const atMatch = line.match(/\bat\s+([A-Z][A-Za-z0-9.'-]*(?:\s+(?:[A-Z]|\d)[A-Za-z0-9.'-]*){0,4})/);
      if (atMatch) {
        const candidate = cleanValue(atMatch[1]);
        if (candidate && isCompanyCandidate(candidate)) return candidate;
      }
    }
    const subjectMatch = line.match(
      /^([A-Z][A-Za-z.'-]*(?:\s+[A-Z][A-Za-z.'-]*){0,2})\s+is\s+(?:dedicated|hiring|looking|committed|proud|excited|seeking)\b/
    );
    if (subjectMatch) {
      const candidate = cleanValue(subjectMatch[1]);
      if (
        candidate &&
        !/^(about|our|the|this|that|we)\b/i.test(candidate) &&
        isCompanyCandidate(candidate)
      ) {
        return candidate;
      }
    }
  }
  return '';
}

function findCompanyAfterTitle(lines, titleIndex) {
  if (titleIndex < 0) return '';
  const lastIndex = Math.min(titleIndex + 3, lines.length - 1);
  for (let index = titleIndex + 1; index <= lastIndex; index += 1) {
    if (isCompanyCandidate(lines[index])) return cleanValue(lines[index]);
  }
  return '';
}

function inferJobMeta(text) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map(cleanLine)
    .filter(Boolean);
  const headLines = lines.slice(0, 40);
  const firstLines = lines.slice(0, 10);

  const labeledTitle = findLabeled(headLines, TITLE_LABEL, isLabeledTitleValue);
  const labeledCompany = findLabeled(headLines, COMPANY_LABEL, isLabeledCompanyValue);
  const splitTitle = findSplitTitle(firstLines);
  const hiringTitle = findHiringTitle(firstLines);
  const earlyFallbackTitle = findFallbackTitle(firstLines);
  const lateFallbackRaw = findFallbackTitle(lines.slice(10, 20));
  const lateFallbackTitle = lateFallbackRaw
    ? { ...lateFallbackRaw, index: lateFallbackRaw.index + 10 }
    : null;
  const fallbackTitle =
    !earlyFallbackTitle
      ? lateFallbackTitle
      : lateFallbackTitle && lateFallbackTitle.score > earlyFallbackTitle.score + 2
        ? lateFallbackTitle
        : earlyFallbackTitle;

  const titleSource = labeledTitle || splitTitle || hiringTitle || fallbackTitle;
  const title = titleSource?.value || titleSource?.title || '';
  const titleIndex = titleSource?.index ?? -1;

  const company =
    labeledCompany?.value ||
    splitTitle?.company ||
    hiringTitle?.company ||
    findAtCompany(firstLines)?.company ||
    findCompanyAfterTitle(lines, titleIndex) ||
    findCompanyBeforeTitle(lines, titleIndex) ||
    findOpenerCompany(lines) ||
    '';

  return {
    title: title.slice(0, 160) || 'Pasted job ad',
    company: company.slice(0, 160) || 'Unknown company'
  };
}

const LABEL_TITLE_MAX_LENGTH = 80;
const LABEL_COMPANY_MAX_LENGTH = 40;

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

function formatEvaluationLabel(evaluation) {
  let title = cleanLabelPart(evaluation?.jobTitle);
  let company = cleanLabelPart(evaluation?.company) || 'Unknown company';

  for (const separator of [' at ', ' - ', ' – ', ' — ', ' | ']) {
    const suffix = `${separator}${company.toLowerCase()}`;
    if (title.toLowerCase().endsWith(suffix)) {
      title = title.slice(0, title.length - suffix.length).trim();
      break;
    }
  }
  title = truncateLabelPart(title, LABEL_TITLE_MAX_LENGTH) || 'Untitled role';
  company = truncateLabelPart(company, LABEL_COMPANY_MAX_LENGTH);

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

function isPlausibleCleanTitle(title) {
  const text = cleanLine(title);
  if (!text) return false;
  if (/^(about\b|position\s*:|title\s*:|role\s*:|job\s+title\s*:)/i.test(text)) return false;
  if (isTaglineTitle(text)) return false;
  if (/^(job\s+title|position\s+title|company\s+name|company|employer|title|role|position)$/i.test(text)) return false;
  if (!isTitleCandidate(text)) return false;
  return scoreTitleCandidate(text) >= 2;
}

function relabelEvaluation(evaluation, jobAd) {
  const result = { ...(evaluation || {}) };
  const description = jobAd?.description;
  if (typeof description !== 'string' || !description.trim()) return result;

  const firstLine =
    description
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)[0] || '';
  const normalizedStoredTitle = cleanLine(evaluation?.jobTitle || '');
  const matchesFirstLine =
    Boolean(firstLine) &&
    Boolean(normalizedStoredTitle) &&
    (normalizedStoredTitle === cleanLine(firstLine.slice(0, 160)) ||
      normalizedStoredTitle === cleanLine(firstLine).slice(0, 160).trim());
  const inferred = inferJobMeta(description);

  if (
    matchesFirstLine &&
    !isPlausibleCleanTitle(normalizedStoredTitle) &&
    inferred.title &&
    inferred.title !== 'Pasted job ad'
  ) {
    result.jobTitle = inferred.title;
  }

  const companyKey = String(result.company || '')
    .trim()
    .toLowerCase()
    .replace(/\.$/, '');
  const companyUnknown = companyKey === '' || companyKey === 'unknown' || companyKey === 'unknown company';
  const companyDuplicatesTitle =
    Boolean(normalizedStoredTitle) && cleanLine(inferred.company || '') === normalizedStoredTitle;
  if (
    companyUnknown &&
    !companyDuplicatesTitle &&
    inferred.company &&
    inferred.company !== 'Unknown company'
  ) {
    result.company = inferred.company;
  }
  return result;
}

module.exports = { inferJobMeta, formatEvaluationLabel, relabelEvaluation };
