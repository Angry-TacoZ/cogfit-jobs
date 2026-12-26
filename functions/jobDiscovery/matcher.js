// Deterministic workstyle-weighted job matching.
//
// This ranking is a pure function of (profile, jobs): same inputs always
// produce the same ordered shortlist. There is no randomness, no clock, and
// no model call here. The AI report runs later, only when the user picks a
// job from the shortlist and clicks Generate (existing evaluateJob path).
//
// Weighting (the product differentiator):
// - Workstyle/cognitive signals carry almost all of the weight. Positive
//   workstyle signals are worth 4 to 8 points each and negative signals
//   demote by 6 to 10 points with a visible caution reason.
// - Resume/tools keyword overlap is a tiebreaker only: RESUME_POINTS_CAP
//   limits it to 6 points, against at most 55 points of positive workstyle
//   signal (measured with an everything-matches profile and job), so resume
//   overlap can never outweigh a workstyle match (about 11% of a maximal
//   workstyle match, well under one quarter).
// - A job needs at least one positive workstyle signal to be suggested.
//   Resume overlap alone never creates a suggestion.
// - Missing profile fields simply produce fewer signals and reasons.
//   Nothing is inferred or fabricated from absent evidence.
//
// The numeric score exists only to order the shortlist server-side. It is
// stripped before the callable responds and must never be shown to users
// as a fit score.

const MAX_SUGGESTIONS = 10;
const MAX_DESCRIPTION_CHARS = 12000;
const RESUME_POINTS_CAP = 6;
const ENERGIZER_POINTS_EACH = 3;
const ENERGIZER_POINTS_CAP = 9;
const DRAINER_POINTS_EACH = 3;
const DRAINER_POINTS_CAP = 9;

const WEIGHTS = Object.freeze({
  autonomyMatch: 8,
  autonomyConflict: -10,
  asyncMatch: 8,
  liveContactConflict: -10,
  ambiguityMatch: 6,
  structureMatch: 4,
  ambiguityConflict: -6,
  deepWorkMatch: 6,
  contextSwitchConflict: -8,
  paceConflict: -8,
  customerContactConflict: -8,
  travelOncallConflict: -8,
  scheduleFlexMatch: 4,
  collaborationMatch: 4,
  systemsMatch: 6,
  energizerEach: ENERGIZER_POINTS_EACH,
  energizerCap: ENERGIZER_POINTS_CAP,
  drainerEach: DRAINER_POINTS_EACH,
  drainerCap: DRAINER_POINTS_CAP,
  resumeCap: RESUME_POINTS_CAP
});

// Job-side signal lexicons. Matching runs over title, department, company,
// location, employment type, remote status, and description, lowercased.
const JOB_SIGNALS = Object.freeze({
  autonomyHigh: [/autonom/, /\bownership\b/, /\bend-to-end\b/, /\bindependent/, /\bdecision rights\b/, /\byou(?:'ll| will) (?:own|lead|drive)\b/, /\bself-directed\b/],
  autonomyLow: [/\bmicromanag/, /\bclosely supervised\b/, /\bdetailed instructions\b/, /\bfollow (?:the|a|our) (?:script|step-by-step|process exactly)\b/, /\bno autonomy\b/],
  asyncWritten: [/\basync/, /\basynchronous\b/, /\bwritten (?:communication|updates|culture)\b/, /\bdocumentation-first\b/, /\bremote-first\b/, /\bwork asynchronously\b/],
  liveCommHigh: [/\blive calls?\b/, /\bphone queue\b/, /\bcall (?:queue|center|centre|volume)\b/, /\bback-to-back\b/, /\bconstant meetings\b/, /\bhigh-volume calls?\b/, /\bcamera-on\b/],
  customerContactHigh: [/\bcustomer-facing\b/, /\bsupport queue\b/, /\btickets?\b[^.]{0,30}\bper (?:day|week)\b/, /\bhandle inbound\b/, /\bcustomer (?:support|escalations?)\b/, /\bphone support\b/],
  paceHigh: [/\bfast-paced\b/, /\bquota\b/, /\bhigh pressure\b/, /\burgent\b/, /\bhit (?:your|the) targets?\b/, /\brapidly changing\b/],
  ambiguityHigh: [/\bambig/, /\bundefined\b/, /\b0 to 1\b/, /\bfrom scratch\b/, /\bopen-ended\b/, /\bfigure it out\b/],
  definedProcess: [/\bplaybook\b/, /\bdocumented (?:process|procedures?)\b/, /\bstep-by-step\b/, /\bclear (?:goals|expectations|success criteria)\b/, /\bstandard operating\b/],
  deepWork: [/\bdeep (?:focus|work)\b/, /\bfocus (?:blocks?|time)\b/, /\bheads-down\b/, /\bminimal meetings\b/, /\bfew meetings\b/, /\bdedicated focus\b/],
  contextSwitchHigh: [/\bcontext switching\b/, /\bwear many hats\b/, /\bjuggle\b/, /\bconstant switching\b/, /\bmany priorities at once\b/],
  scheduleFlex: [/\bflexible (?:schedule|hours|work)\b/, /\bwork (?:on your|when you)\b/, /\basync hours\b/],
  travelOncall: [/\bon-call\b/, /\bon call\b/, /\bextensive travel\b/, /\bfrequent travel\b/, /\btravel\b[^.]{0,20}\d+\s*%/, /\bweekend (?:work|coverage|shifts?)\b/],
  systemsSignals: [/\bsystems?\b/, /\broot cause\b/, /\bworkflows?\b/, /\bautomation\b/, /\bprocess improvement\b/, /\bimprove processes\b/],
  collaborationHigh: [/\bcross-functional\b/, /\bpartner (?:closely|with)\b/, /\bstakeholders?\b/]
});

function asText(value) {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.filter((item) => typeof item === 'string').join(' ');
  return '';
}

function asTextArray(value) {
  if (Array.isArray(value)) return value.filter((item) => typeof item === 'string' && item.trim());
  if (typeof value === 'string' && value.trim()) return [value];
  return [];
}

function hasAny(text, patterns) {
  return patterns.some((pattern) => pattern.test(text));
}

function jobHasSignal(jobText, signal) {
  return hasAny(jobText, JOB_SIGNALS[signal]);
}

function averageSystemsScore(profile) {
  const score = profile && typeof profile === 'object' ? profile.systems_thinking_score : null;
  if (!score || typeof score !== 'object') return null;
  const values = Object.values(score).filter((value) => Number.isFinite(Number(value)));
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + Number(value), 0) / values.length;
}

function hasNegatedMention(text, keywordSource) {
  const source = String(text || '');
  const keyword = new RegExp(`\\b(?:${keywordSource})`, 'i');
  const negationPattern = /\b(?:do not|don't|doesn't|does not|not|no|without|never|dislikes?|avoid\w*|hates?)\b[^.,;]{0,60}/gi;
  for (const match of source.matchAll(negationPattern)) {
    if (keyword.test(match[0])) return true;
  }
  const keywordWithStem = new RegExp(`\\b(?:${keywordSource})\\w*`, 'gi');
  const copulaNegation = /\b(?:is\s+not|isn't|is\s+never|are\s+not|aren't|are\s+never|was\s+not|wasn't|was\s+never)\s+(?:wanted|for\s+me)\b/i;
  for (const clause of source.split(/[.;]/)) {
    const negMatch = clause.match(copulaNegation);
    if (!negMatch) continue;
    const before = clause.slice(0, negMatch.index);
    const kwMatches = [...before.matchAll(keywordWithStem)];
    if (!kwMatches.length) continue;
    const last = kwMatches[kwMatches.length - 1];
    const intervening = before.slice(last.index + last[0].length);
    if (/\bmicromanag|supervis|step-by-step|detailed instructions/i.test(intervening)) continue;
    return true;
  }
  return false;
}

function deriveProfileSignals(profile) {
  const autonomyText = [asText(profile.autonomy_needs), asText(profile.energizers), asText(profile.preferred_problem_structure)].join(' ').toLowerCase();
  const commText = asText(profile.communication_preferences).toLowerCase();
  const interactionText = [asText(profile.interaction_limits), asText(profile.drainers)].join(' ').toLowerCase();
  const problemText = [asText(profile.preferred_problem_structure), asText(profile.energizers)].join(' ').toLowerCase();
  const drainerText = [asText(profile.drainers), asText(profile.negative_fit_patterns), asText(profile.hidden_costs)].join(' ').toLowerCase();
  const energizerText = asText(profile.energizers).toLowerCase();
  const constraintsText = asText(profile.constraints).toLowerCase();
  const systemsAverage = averageSystemsScore(profile);

  const preferSupervised =
    /(prefer|want|like|love|enjoy)\w*[^.]{0,40}(closely supervised|micromanag|detailed instructions|step-by-step)/i.test(autonomyText) &&
    !hasNegatedMention(autonomyText, 'micromanag|closely supervised|detailed instructions|step-by-step');
  const wantsAutonomy =
    /\bautonom|ownership|\bown\b|independent|self-directed|decision ?rights|micromanag/.test(autonomyText) &&
    !hasNegatedMention(autonomyText, 'autonom|ownership|independent|own|self-directed') &&
    !preferSupervised;
  const preferLive =
    /(prefer|like|love|enjoy)\w*[^.]{0,40}(live|phone|meetings|calls)/i.test(commText) &&
    !hasNegatedMention(commText, 'live|phone|meeting|call');
  const prefersAsync =
    /\basync|written|writing|documentation|documented/.test(commText) &&
    !hasNegatedMention(commText, 'async|written|writing|documentation') &&
    !preferLive;
  const highLiveTolerance =
    /(high|good|great|strong) tolerance[^.]{0,50}(live|phone|meeting|queue|call)/i.test(interactionText) ||
    /(enjoy|tolerate|like|love)\w*[^.]{0,40}(meetings|calls|queues|phone)/i.test(interactionText);
  const lowLiveTolerance =
    /low tolerance|phone|call|live|queue|back-to-back|meeting/.test(interactionText) &&
    !highLiveTolerance &&
    !hasNegatedMention(interactionText, 'live|phone|call|queue|meeting');
  const likesAmbiguity =
    /ambig|undefined|open-ended|from scratch|messy|new problem/.test(problemText) &&
    !hasNegatedMention(problemText, 'ambig|undefined|open-ended|from scratch|messy');
  const wantsDeepWork =
    (/deep focus|focus blocks|focus time|heads-down|deep work|long stretches/.test(energizerText) ||
      /deep focus|focus blocks|focus time|heads-down|deep work/.test(problemText)) &&
    !hasNegatedMention([energizerText, problemText].join(' '), 'deep|focus|heads-down');

  return {
    wantsAutonomy,
    prefersAsync,
    lowLiveTolerance,
    likesAmbiguity,
    wantsStructure: /clear goals|structure|defined|playbook|constraints|success criteria|process/.test(problemText),
    pressureSensitive: /quota|pressure|urgent|fast-paced|fast paced|sales pressure|targets/.test(drainerText),
    customerSensitive: /customer|support queue|call|phone|tickets|escalation/.test([drainerText, interactionText].join(' ')),
    wantsDeepWork,
    travelSensitive: /travel|on-call|on call|weekend/.test([drainerText, interactionText, constraintsText].join(' ')),
    scheduleFlexWanted: /flexib|flexible|own schedule|work (?:on your|when you)/.test([energizerText, constraintsText].join(' ')),
    collaborationWanted: /collaborat|partner|teamwork|work with/.test(energizerText),
    systemsOriented: (systemsAverage !== null && systemsAverage >= 3.5) || /systems|root cause|workflows/.test(energizerText)
  };
}

function significantTokens(text) {
  return String(text || '').toLowerCase().match(/[a-z0-9+#.]{2,}/g) || [];
}

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function wordTokens(text) {
  return String(text || '').toLowerCase().match(/[a-z0-9+#.]{2,}/g) || [];
}

function phraseMatchesJob(phrase, jobText, { requireAllTokens = false } = {}) {
  const normalizedPhrase = String(phrase || '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (!normalizedPhrase) return false;
  const allTokens = significantTokens(normalizedPhrase);
  const tokens = allTokens.filter((token) => token.length >= 4);
  if (requireAllTokens) {
    const targets = allTokens.length ? allTokens : [normalizedPhrase];
    return targets.every((token) =>
      new RegExp(`(?<![a-z0-9])${escapeRegExp(token)}(?![a-z0-9])`).test(jobText)
    );
  }
  if (!tokens.length) return false;
  if (jobText.includes(normalizedPhrase)) return true;
  // Energizer/drainer phrases need proximity evidence: every significant
  // token must appear within one small window of words, so scattered
  // substrings across a long description cannot fabricate a match.
  const jobTokens = wordTokens(jobText);
  const windowSize = tokens.length + 4;
  for (let index = 0; index < jobTokens.length; index += 1) {
    const window = new Set(jobTokens.slice(index, index + windowSize));
    if (tokens.every((token) => window.has(token))) return true;
  }
  return false;
}

function scoreWorkstyle(profileSignals, profile, jobText, reasons, cautions) {
  let points = 0;
  const addMatch = (value, text) => { points += value; reasons.push(text); };
  const addCaution = (value, text) => { points += value; cautions.push(text); };

  if (profileSignals.wantsAutonomy && jobHasSignal(jobText, 'autonomyHigh')) {
    addMatch(WEIGHTS.autonomyMatch, 'Ownership or autonomy language matches your autonomy needs.');
  }
  if (profileSignals.wantsAutonomy && jobHasSignal(jobText, 'autonomyLow')) {
    addCaution(WEIGHTS.autonomyConflict, 'Caution: the role signals close supervision, which conflicts with your autonomy needs.');
  }
  if (profileSignals.prefersAsync && jobHasSignal(jobText, 'asyncWritten')) {
    addMatch(WEIGHTS.asyncMatch, 'Asynchronous or written communication matches your communication preferences.');
  }
  if (profileSignals.lowLiveTolerance && jobHasSignal(jobText, 'liveCommHigh')) {
    addCaution(WEIGHTS.liveContactConflict, 'Caution: the role signals heavy live call or meeting load, which conflicts with your interaction limits.');
  }
  if (profileSignals.likesAmbiguity && jobHasSignal(jobText, 'ambiguityHigh')) {
    addMatch(WEIGHTS.ambiguityMatch, 'Ambiguous problem signals match your preferred problem structure.');
  }
  if (profileSignals.wantsStructure && jobHasSignal(jobText, 'definedProcess')) {
    addMatch(WEIGHTS.structureMatch, 'Defined process signals match your preference for clear structure.');
  }
  if (profileSignals.wantsStructure && !profileSignals.likesAmbiguity && jobHasSignal(jobText, 'ambiguityHigh') && !jobHasSignal(jobText, 'definedProcess')) {
    addCaution(WEIGHTS.ambiguityConflict, 'Caution: ambiguous problem signals conflict with your preference for defined structure.');
  }
  if (profileSignals.wantsDeepWork && jobHasSignal(jobText, 'deepWork')) {
    addMatch(WEIGHTS.deepWorkMatch, 'Focus block signals match your preference for deep individual work.');
  }
  if (profileSignals.wantsDeepWork && jobHasSignal(jobText, 'contextSwitchHigh')) {
    addCaution(WEIGHTS.contextSwitchConflict, 'Caution: constant context switching signals conflict with your need for focus blocks.');
  }
  if (profileSignals.pressureSensitive && jobHasSignal(jobText, 'paceHigh')) {
    addCaution(WEIGHTS.paceConflict, 'Caution: pace or quota pressure signals match patterns listed as draining for you.');
  }
  if (profileSignals.customerSensitive && jobHasSignal(jobText, 'customerContactHigh')) {
    addCaution(WEIGHTS.customerContactConflict, 'Caution: high-volume customer contact signals match patterns listed as draining for you.');
  }
  if (profileSignals.travelSensitive && jobHasSignal(jobText, 'travelOncall')) {
    addCaution(WEIGHTS.travelOncallConflict, 'Caution: travel or on-call signals conflict with your stated limits.');
  }
  if (profileSignals.scheduleFlexWanted && jobHasSignal(jobText, 'scheduleFlex')) {
    addMatch(WEIGHTS.scheduleFlexMatch, 'Schedule flexibility signals match your stated preferences.');
  }
  if (profileSignals.collaborationWanted && jobHasSignal(jobText, 'collaborationHigh')) {
    addMatch(WEIGHTS.collaborationMatch, 'Collaboration signals match the teamwork patterns in your profile.');
  }
  if (profileSignals.systemsOriented) {
    const matchedIndexes = JOB_SIGNALS.systemsSignals
      .map((pattern, index) => (pattern.test(jobText) ? index : -1))
      .filter((index) => index >= 0);
    const matchedGroups = new Set(
      matchedIndexes.map((index) => (index === 4 || index === 5 ? 'process' : String(index)))
    );
    if (matchedGroups.size >= 2) {
      addMatch(WEIGHTS.systemsMatch, 'Systems, workflow, or root-cause signals match your systems thinking evidence.');
    }
  }

  let energizerPoints = 0;
  const sortedEnergizers = [...asTextArray(profile.energizers)].sort((a, b) =>
    a.trim().toLowerCase().localeCompare(b.trim().toLowerCase())
  );
  for (const phrase of sortedEnergizers) {
    if (energizerPoints >= WEIGHTS.energizerCap) break;
    if (phraseMatchesJob(phrase, jobText)) {
      energizerPoints += WEIGHTS.energizerEach;
      reasons.push(`Energizer match: "${phrase.trim().slice(0, 80)}" appears in this role.`);
    }
  }
  points += Math.min(energizerPoints, WEIGHTS.energizerCap);

  let drainerPoints = 0;
  const drainerPhrases = [
    ...asTextArray(profile.drainers),
    ...asTextArray(profile.negative_fit_patterns),
    ...asTextArray(profile.hidden_costs)
  ].sort((a, b) => a.trim().toLowerCase().localeCompare(b.trim().toLowerCase()));
  const seenDrainers = new Set();
  for (const phrase of drainerPhrases) {
    const key = phrase.trim().toLowerCase();
    if (!key || seenDrainers.has(key)) continue;
    seenDrainers.add(key);
    if (drainerPoints <= -WEIGHTS.drainerCap) break;
    if (phraseMatchesJob(phrase, jobText)) {
      drainerPoints -= WEIGHTS.drainerEach;
      cautions.push(`Caution: "${phrase.trim().slice(0, 80)}" from your draining patterns appears in this role.`);
    }
  }
  points += Math.max(drainerPoints, -WEIGHTS.drainerCap);

  return points;
}

function scoreResumeTiebreaker(profile, jobText) {
  let points = 0;
  for (const term of asTextArray(profile.tools_and_skills)) {
    if (points >= RESUME_POINTS_CAP) break;
    if (phraseMatchesJob(term, jobText, { requireAllTokens: true })) points += 1;
  }
  for (const term of asTextArray(profile.target_role_families)) {
    if (points >= RESUME_POINTS_CAP) break;
    if (phraseMatchesJob(term, jobText, { requireAllTokens: true })) points += 1;
  }
  for (const term of asTextArray(profile.strongest_evidence)) {
    if (points >= RESUME_POINTS_CAP) break;
    if (phraseMatchesJob(term, jobText)) points += 1;
  }
  return Math.min(points, RESUME_POINTS_CAP);
}

function jobTextFor(job) {
  return [
    asText(job.title),
    asText(job.department),
    asText(job.companyName),
    asText(job.location),
    asText(job.employmentType),
    asText(job.remoteStatus),
    asText(job.description).slice(0, 20000)
  ].join('\n').toLowerCase();
}

function dateValue(job) {
  const parsed = Date.parse(job.datePosted || '');
  return Number.isFinite(parsed) ? parsed : -1;
}

function compareSuggestions(a, b) {
  if (a.workstylePoints !== b.workstylePoints) return b.workstylePoints - a.workstylePoints;
  if (a.resumePoints !== b.resumePoints) return b.resumePoints - a.resumePoints;
  const dateDiff = dateValue(b) - dateValue(a);
  if (dateDiff !== 0) return dateDiff;
  const titleA = String(a.title || '').toLowerCase();
  const titleB = String(b.title || '').toLowerCase();
  if (titleA < titleB) return -1;
  if (titleA > titleB) return 1;
  const urlA = String(a.sourceUrl || '');
  const urlB = String(b.sourceUrl || '');
  if (urlA < urlB) return -1;
  if (urlA > urlB) return 1;
  const idA = String(a.externalJobId || '');
  const idB = String(b.externalJobId || '');
  if (idA < idB) return -1;
  if (idA > idB) return 1;
  return 0;
}

function matchJobs(profile, jobs, { limit = MAX_SUGGESTIONS } = {}) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile) || !Array.isArray(jobs)) {
    return [];
  }
  const profileSignals = deriveProfileSignals(profile);
  const suggestions = [];

  for (const job of jobs) {
    if (!job || typeof job !== 'object') continue;
    const descriptionText = asText(job.description);
    if (descriptionText.trim().length < 120) continue;
    const jobText = jobTextFor(job);
    if (!jobText.trim()) continue;
    const reasons = [];
    const cautions = [];
    const workstylePoints = scoreWorkstyle(profileSignals, profile, jobText, reasons, cautions);
    if (workstylePoints <= 0) continue;
    const resumePoints = scoreResumeTiebreaker(profile, jobText);
    if (resumePoints > 0) {
      reasons.push('Tools or role-family terms overlap with your profile. This is a small tiebreaker only.');
    }
    suggestions.push({
      title: asText(job.title),
      companyName: asText(job.companyName),
      companyIdentifier: asText(job.companyIdentifier),
      location: asText(job.location) || 'Unknown',
      remoteStatus: asText(job.remoteStatus) || 'unknown',
      employmentType: asText(job.employmentType) || null,
      department: asText(job.department) || null,
      datePosted: asText(job.datePosted) || null,
      sourceUrl: asText(job.sourceUrl),
      applyUrl: asText(job.applyUrl),
      externalJobId: asText(job.externalJobId),
      description: descriptionText.slice(0, MAX_DESCRIPTION_CHARS),
      descriptionTruncated: descriptionText.length > MAX_DESCRIPTION_CHARS,
      reasons: reasons.slice(0, 8),
      cautions: cautions.slice(0, 6),
      score: workstylePoints + resumePoints,
      workstylePoints,
      resumePoints
    });
  }

  suggestions.sort(compareSuggestions);
  const cappedLimit = Number.isInteger(limit) && limit > 0 ? limit : MAX_SUGGESTIONS;
  return suggestions.slice(0, cappedLimit);
}

module.exports = {
  JOB_SIGNALS,
  MAX_SUGGESTIONS,
  WEIGHTS,
  matchJobs
};
