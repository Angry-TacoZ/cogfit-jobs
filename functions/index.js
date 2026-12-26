const { initializeApp } = require('firebase-admin/app');
const { FieldValue } = require('firebase-admin/firestore');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { defineInt, defineSecret, defineString } = require('firebase-functions/params');
const { GoogleGenAI } = require('@google/genai');
const { buildGeminiJsonConfig } = require('./geminiConfig');
const {
  getGeminiResponseDiagnostics,
  getGeminiResponseText,
  isRetryableGeminiError,
  parseGeminiJson,
  summarizeGeminiError
} = require('./geminiResponse');
const { createFirestore } = require('./firestoreClient');
const { fetchAshbyBoards } = require('./jobDiscovery/ashbyFetcher');
const { matchJobs } = require('./jobDiscovery/matcher');
const {
  PayloadValidationError,
  workFitProfileSchema,
  normalizeEvaluation,
  normalizeEvaluationEvidence,
  normalizeFeedbackPayload,
  normalizeJobAd,
  normalizeMatchingProfile,
  normalizeProfileAnswers,
  normalizeResumeEvidence,
  normalizeWorkFitProfile
} = require('./payloadValidation');
const { relabelEvaluation } = require('./jobMeta');

const app = initializeApp();
const db = createFirestore(app);
const geminiApiKey = defineSecret('GEMINI_API_KEY');
const geminiModel = defineString('GEMINI_MODEL', { default: 'gemini-3.6-flash' });
const adminEmails = defineString('ADMIN_EMAILS', { default: '' });
const userDailyLimit = defineInt('USER_DAILY_EVALUATION_LIMIT', { default: 5 });
const globalDailyLimit = defineInt('GLOBAL_DAILY_EVALUATION_LIMIT', { default: 50 });

function getDayKey() {
  return new Date().toISOString().slice(0, 10);
}

function withPayloadValidation(callback) {
  try {
    return callback();
  } catch (error) {
    if (error instanceof PayloadValidationError) {
      throw new HttpsError('invalid-argument', error.message);
    }
    throw error;
  }
}

function normalizeRequestEvidence(data) {
  if (data?.evidence) {
    return normalizeEvaluationEvidence(data.evidence);
  }

  return normalizeEvaluationEvidence({
    resumeEvidence: data?.resumeEvidence || null,
    questionnaireEvidence: {
      profile: data?.profile,
      answers: data?.answers || {}
    }
  });
}

function validateRequest(data) {
  return withPayloadValidation(() => ({
    evidence: normalizeRequestEvidence(data),
    jobAd: normalizeJobAd(data?.jobAd, { requireMinimumDescription: true })
  }));
}

function validateProfileRequest(data) {
  const payload = withPayloadValidation(() => ({
    answers: normalizeProfileAnswers(data?.answers),
    draftProfile: normalizeWorkFitProfile(data?.draftProfile),
    resumeEvidence: normalizeResumeEvidence(data?.resumeEvidence)
  }));
  const answeredCount = Object.values(payload.answers).filter((value) => String(value || '').trim().length > 0).length;
  if (answeredCount < 12) {
    throw new HttpsError('invalid-argument', 'Answer more profile questions before generating the final work-fit profile.');
  }

  return payload;
}

function isQuotaExempt(authToken = {}) {
  if (authToken.admin === true) {
    return true;
  }

  const email = String(authToken.email || '').trim().toLowerCase();
  if (!email) {
    return false;
  }

  return adminEmails.value()
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
    .includes(email);
}

function requireAdmin(request) {
  if (!isQuotaExempt(request.auth?.token || {})) {
    throw new HttpsError('permission-denied', 'Admin access is required.');
  }
}

async function enforceDailyQuota(uid, authToken) {
  if (isQuotaExempt(authToken)) {
    return;
  }

  const day = getDayKey();
  const userRef = db.collection('usageCounters').doc(`user_${uid}_${day}`);
  const globalRef = db.collection('usageCounters').doc(`global_${day}`);
  const userLimit = userDailyLimit.value();
  const allUsersLimit = globalDailyLimit.value();

  await db.runTransaction(async (transaction) => {
    const [userSnap, globalSnap] = await Promise.all([
      transaction.get(userRef),
      transaction.get(globalRef)
    ]);
    const userCount = userSnap.exists ? userSnap.data().count || 0 : 0;
    const globalCount = globalSnap.exists ? globalSnap.data().count || 0 : 0;

    if (userCount >= userLimit) {
      throw new HttpsError('resource-exhausted', `Daily live analysis limit reached. Limit: ${userLimit}.`);
    }
    if (globalCount >= allUsersLimit) {
      throw new HttpsError('resource-exhausted', 'Global daily live analysis limit reached. Try again later.');
    }

    transaction.set(userRef, {
      count: FieldValue.increment(1),
      day,
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
    transaction.set(globalRef, {
      count: FieldValue.increment(1),
      day,
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
  });
}

function buildPrompt(evidence, jobAd) {
  return [
    'You are CogFit Jobs, a direct job-fit evaluator for nontraditional candidates.',
    'Do not act like a generic career coach. Do not flatter. Do not fake certainty.',
    'Base the report only on the supplied resume evidence, questionnaire evidence, and job ad.',
    'State uncertainty and missing evidence explicitly.',
    'Use resume evidence for qualifications, skills evidence, ATS alignment, title alignment, and callback likelihood.',
    'Use questionnaire evidence for cognitive fit, sustainable workstyle, autonomy, interaction preferences, communication mode, and environmental fit.',
    'Do not infer workstyle preferences from resume evidence.',
    'Do not say a skill, tool, title, or evidence item is absent if it appears in the resume evidence JSON.',
    'If an item appears in resume evidence but the role needs deeper, more specific, or domain-specific proof, say exactly that instead.',
    'Treat Power BI, BI dashboards, reporting dashboards, and SQL dashboards as dashboarding or BI evidence when judging skills match.',
    'Separate tool presence from evidence depth. Example: Power BI may be present, while executive-ready financial reporting proof may still be thin.',
    'Score callback likelihood separately from actual ability and sustainability.',
    'Culture / Workstyle Risk is risk severity, so higher is worse.',
    'Avoid em dashes in all prose.',
    '',
    'Scoring requirements:',
    '- Role Fit Score considers skills match, project evidence, domain match, role-family match, and title or credential gap.',
    '- Callback Likelihood considers formal title match, years, degree or cert requirements, ATS keyword match, portfolio evidence, competitiveness, and networking bypass potential.',
    '- Cognitive Fit Score considers autonomy, ambiguity type, complexity, repetition, customer/contact load, communication mode, building versus operating versus selling balance, travel, and schedule demands.',
    '- The Cognitive Fit explanation must connect at least two concrete demands from the job ad to the candidate\'s questionnaire evidence. Name the relevant working-style preference or limit, explain whether the role supports or conflicts with it, and describe the likely cognitive effect. Do not only restate the role duties.',
    '- Culture / Workstyle Risk considers micromanagement, quota pressure, call-center work, heavy live meetings, political friction, vague fast-paced chaos, travel, unclear ownership, and innovation theater.',
    '',
    `Resume evidence JSON:\n${JSON.stringify(evidence.resumeEvidence, null, 2)}`,
    '',
    `Questionnaire evidence JSON:\n${JSON.stringify(evidence.questionnaireEvidence, null, 2)}`,
    '',
    `Job ad JSON:\n${JSON.stringify(jobAd, null, 2)}`
  ].join('\n');
}

function buildReportPrompt(evidence, jobAd) {
  return [
    buildPrompt(evidence, jobAd),
    '',
    'Return exactly one valid JSON object. Do not use Markdown. Do not include comments.',
    'Keep prose concise. Each string field should be one or two practical sentences.',
    'Each list should contain 2 to 4 short items.',
    'Use this exact JSON shape:',
    JSON.stringify({
      overallRecommendation: 'Direct recommendation with uncertainty stated.',
      decision: 'Apply | Maybe | Skip',
      scores: {
        roleFit: 0,
        callbackLikelihood: 0,
        cognitiveFit: 0,
        workstyleRisk: 0,
        systemsMatch: 0,
        skillsEvidence: 0,
        confidence: 0
      },
      sections: {
        systemsThinkingMatch: 'Why the systems-thinking score is justified.',
        skillsEvidenceMatch: 'Why the skills and evidence score is justified.',
        dayToDayReality: 'Briefly describe the likely day-to-day work from the ad, then connect at least two concrete demands to the candidate\'s questionnaire-based cognitive working style and explain the likely support or friction and cognitive effect.',
        potentialRisks: ['Risk to verify'],
        resumePositioningAngle: 'How to frame the candidate for this role.',
        interviewTalkingPoints: ['Specific talking point'],
        verifyBeforeApplying: ['Specific question to verify'],
        improveScore: ['Evidence or constraint that would improve the score'],
        evidenceToAdd: ['Artifact or proof to add']
      },
      missingInformation: ['Missing evidence or uncertainty'],
      assumptions: ['Visible assumption made from the supplied data']
    })
  ].join('\n');
}

function mergeUniqueLimited(primary = [], secondary = [], limit = 20) {
  const seen = new Set();
  const merged = [];
  for (const value of [...primary, ...secondary]) {
    const text = String(value || '').trim();
    const key = text.toLowerCase();
    if (!text || seen.has(key)) {
      continue;
    }
    seen.add(key);
    merged.push(text);
    if (merged.length >= limit) {
      break;
    }
  }
  return merged;
}

function preserveDraftEvidence(profile, draftProfile) {
  return {
    ...profile,
    strongest_evidence: mergeUniqueLimited(profile.strongest_evidence, draftProfile.strongest_evidence, 10),
    tools_and_skills: mergeUniqueLimited(profile.tools_and_skills, draftProfile.tools_and_skills, 20),
    misunderstood_resume_signals: mergeUniqueLimited(profile.misunderstood_resume_signals, draftProfile.misunderstood_resume_signals, 8)
  };
}

function buildProfilePrompt(answers, draftProfile, resumeEvidence) {
  return [
    'You are CogFit Jobs, creating a final Work-Fit Profile for a nontraditional candidate.',
    'Use the supplied questionnaire answers as the primary evidence.',
    'Use structured resume evidence for qualifications, named tools, titles, domains, and project facts.',
    'Do not infer cognitive or workstyle preferences from resume evidence.',
    'Use the JavaScript first-pass profile only as a rough draft, not as ground truth.',
    'Preserve explicitly named tools, platforms, project artifacts, and dashboard evidence from the answers unless they are clearly irrelevant duplicates.',
    'Do not drop named evidence such as SQL, Power BI, BI dashboards, APIs, programming languages, deployed apps, or portfolio artifacts.',
    'Do not diagnose medical conditions. Do not add claims the user did not support.',
    'If evidence is missing, lower confidence and name the missing information.',
    'Infer systems thinking from answer structure, not self-labels.',
    'Look for root causes, downstream effects, incentives, workflows, constraints, failure modes, repeated patterns, and process redesign.',
    'Avoid em dashes in all prose.',
    '',
    'Final profile fields must be concise, evidence-based, and useful for later job-ad evaluation.',
    '',
    `Structured resume evidence JSON:\n${JSON.stringify(resumeEvidence, null, 2)}`,
    '',
    `Questionnaire answers JSON:\n${JSON.stringify(answers, null, 2)}`,
    '',
    `JavaScript first-pass profile JSON:\n${JSON.stringify(draftProfile, null, 2)}`
  ].join('\n');
}

function logGeminiJsonParseFailure(response, outputLabel, error) {
  const text = getGeminiResponseText(response);
  console.error('Gemini JSON parse failed', {
    outputLabel,
    textLength: text.length,
    firstCharacter: text.trim().slice(0, 1),
    lastCharacter: text.trim().slice(-1),
    ...getGeminiResponseDiagnostics(response),
    error: apiErrorSummary(error)
  });
}

async function requireProtectedUser(request, actionLabel, { consumeQuota = false } = {}) {
  if (!request.auth || !request.auth.uid) {
    throw new HttpsError('unauthenticated', `Sign in is required before ${actionLabel}.`);
  }
  if (request.auth.token?.firebase?.sign_in_provider === 'anonymous') {
    throw new HttpsError('permission-denied', `Anonymous accounts cannot run ${actionLabel}.`);
  }
  if (!request.app) {
    throw new HttpsError('failed-precondition', `Firebase App Check is required before ${actionLabel}.`);
  }
  if (consumeQuota) {
    await enforceDailyQuota(request.auth.uid, request.auth.token);
  }
}

function apiErrorSummary(error) {
  return summarizeGeminiError(error);
}

function isTransientGeminiError(error) {
  const status = Number(error?.status);
  const message = String(error?.message || '').toLowerCase();
  return status === 429 || status >= 500 || message.includes('unavailable') || message.includes('high demand');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function classifyGeminiFailures(failures, outputLabel = 'structured JSON') {
  const statusValues = failures.map((failure) => Number(failure.error?.status)).filter(Boolean);
  const messages = failures.map((failure) => String(failure.error?.message || '').toLowerCase()).join('\n');

  if (statusValues.some((status) => status === 401 || status === 403) || messages.includes('permission') || messages.includes('api key')) {
    return {
      code: 'failed-precondition',
      message: 'Gemini rejected the server request. The API key, billing, or model API permissions may need to be checked.'
    };
  }
  if (statusValues.some((status) => status === 404) || messages.includes('not found')) {
    return {
      code: 'failed-precondition',
      message: 'The configured Gemini model is not available to this API key yet.'
    };
  }
  if (statusValues.some((status) => status === 400) && (messages.includes('model') || messages.includes('invalid'))) {
    return {
      code: 'failed-precondition',
      message: 'Gemini rejected the configured model or structured output request. Check the GEMINI_MODEL Functions setting.'
    };
  }
  if (statusValues.some((status) => status === 429) || messages.includes('quota')) {
    return {
      code: 'resource-exhausted',
      message: 'Gemini quota or rate limit was reached. Try again later.'
    };
  }
  if (statusValues.some((status) => status >= 500) || messages.includes('unavailable')) {
    return {
      code: 'unavailable',
      message: 'Gemini was temporarily unavailable while generating the report. Try again in a few minutes.'
    };
  }
  if (failures.some((failure) => failure.error?.isGeminiOutputError
    || failure.error?.name === 'SyntaxError'
    || String(failure.error?.message || '').includes('JSON'))) {
    return {
      code: 'failed-precondition',
      message: `Gemini returned an incomplete or invalid ${outputLabel}. Try generating the report again.`
    };
  }

  return {
    code: 'failed-precondition',
    message: `Live Gemini generation failed after retrying supported ${outputLabel} output modes.`
  };
}

function toCallableError(error, fallbackMessage, outputLabel = 'structured JSON') {
  if (error instanceof HttpsError) {
    return error;
  }
  if (error instanceof PayloadValidationError) {
    return new HttpsError('invalid-argument', error.message);
  }

  const classified = classifyGeminiFailures([{ error: apiErrorSummary(error) }], outputLabel);
  console.error('Callable action failed unexpectedly', apiErrorSummary(error));
  return new HttpsError(classified.code || 'failed-precondition', classified.message || fallbackMessage);
}

async function runCallableAction(actionLabel, callback, outputLabel) {
  try {
    return await callback();
  } catch (error) {
    throw toCallableError(error, `${actionLabel} failed on the server.`, outputLabel);
  }
}

function plainJsonPrompt(prompt, schema) {
  return [
    prompt,
    '',
    'Return only valid JSON. Do not wrap it in Markdown.',
    'The JSON must match this schema:',
    JSON.stringify(schema)
  ].join('\n');
}

async function callGeminiJson(client, model, prompt, schema, maxOutputTokens, schemaMode) {
  const contents = schemaMode === 'plain'
    ? plainJsonPrompt(prompt, schema)
    : prompt;

  return client.models.generateContent({
    model,
    contents,
    config: buildGeminiJsonConfig({ maxOutputTokens, schema, schemaMode })
  });
}

async function generateStructuredGemini(prompt, schema, maxOutputTokens, outputLabel = 'structured JSON') {
  const apiKey = geminiApiKey.value();
  if (!apiKey) {
    throw new HttpsError('failed-precondition', 'GEMINI_API_KEY is not configured on the server.');
  }

  const model = geminiModel.value();
  const client = new GoogleGenAI({ apiKey });
  const attempts = [
    { model, schemaMode: 'schema' },
    { model, schemaMode: 'jsonSchema' },
    { model, schemaMode: 'plain' }
  ];

  const failures = [];
  for (const attempt of attempts) {
    for (let retry = 0; retry < 3; retry += 1) {
      try {
        const response = await callGeminiJson(client, attempt.model, prompt, schema, maxOutputTokens, attempt.schemaMode);
        try {
          return parseGeminiJson(response, outputLabel);
        } catch (error) {
          logGeminiJsonParseFailure(response, outputLabel, error);
          throw error;
        }
      } catch (error) {
        const failure = { ...attempt, retry, error: apiErrorSummary(error) };
        failures.push(failure);
        console.error('Gemini JSON generation attempt failed', failure);
        if (!isTransientGeminiError(error) || retry === 2) {
          break;
        }
        await sleep(1200 * (retry + 1));
      }
    }
  }

  const classified = classifyGeminiFailures(failures, outputLabel);
  throw new HttpsError(classified.code, classified.message);
}

async function generatePlainGeminiJson(prompt, maxOutputTokens, outputLabel = 'structured JSON') {
  const apiKey = geminiApiKey.value();
  if (!apiKey) {
    throw new HttpsError('failed-precondition', 'GEMINI_API_KEY is not configured on the server.');
  }

  const model = geminiModel.value();
  const client = new GoogleGenAI({ apiKey });
  const failures = [];

  for (let retry = 0; retry < 2; retry += 1) {
    try {
      const response = await client.models.generateContent({
        model,
        contents: prompt,
        config: buildGeminiJsonConfig({ maxOutputTokens, schemaMode: 'plain' })
      });
      try {
        return parseGeminiJson(response, outputLabel);
      } catch (error) {
        logGeminiJsonParseFailure(response, outputLabel, error);
        throw error;
      }
    } catch (error) {
      const failure = { model, schemaMode: 'plain', retry, error: apiErrorSummary(error) };
      failures.push(failure);
      console.error('Gemini plain JSON generation attempt failed', failure);
      if (!isRetryableGeminiError(error) || retry === 1) {
        break;
      }
      await sleep(1200 * (retry + 1));
    }
  }

  const classified = classifyGeminiFailures(failures, outputLabel);
  throw new HttpsError(classified.code, classified.message);
}

exports.generateProfile = onCall(
  {
    region: 'us-central1',
    invoker: 'public',
    enforceAppCheck: true,
    maxInstances: 1,
    timeoutSeconds: 60,
    memory: '256MiB',
    secrets: [geminiApiKey]
  },
  async (request) => {
    await requireProtectedUser(request, 'live profile generation', { consumeQuota: true });
    const { answers, draftProfile, resumeEvidence } = validateProfileRequest(request.data);
    const generatedProfile = await generateStructuredGemini(
      buildProfilePrompt(answers, draftProfile, resumeEvidence),
      workFitProfileSchema,
      3200,
      'structured profile'
    );
    return withPayloadValidation(() => normalizeWorkFitProfile(preserveDraftEvidence(generatedProfile, draftProfile)));
  }
);

exports.saveProfile = onCall(
  {
    region: 'us-central1',
    invoker: 'public',
    enforceAppCheck: true,
    maxInstances: 1,
    timeoutSeconds: 30,
    memory: '256MiB'
  },
  async (request) => {
    await requireProtectedUser(request, 'profile storage');
    const { profile, answers, resumeEvidence } = withPayloadValidation(() => ({
      profile: normalizeWorkFitProfile(request.data?.profile),
      answers: normalizeProfileAnswers(request.data?.answers || {}),
      resumeEvidence: normalizeResumeEvidence(request.data?.resumeEvidence)
    }));

    const profileId = profile.profile_id || crypto.randomUUID();
    const profileWithId = { ...profile, profile_id: profileId };
    await db.doc(`users/${request.auth.uid}/profiles/${profileId}`).set({
      profile: profileWithId,
      answers: answers || {},
      resumeEvidence,
      updatedAt: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp()
    }, { merge: true });
    return profileWithId;
  }
);

exports.saveEvaluation = onCall(
  {
    region: 'us-central1',
    invoker: 'public',
    enforceAppCheck: true,
    maxInstances: 1,
    timeoutSeconds: 30,
    memory: '256MiB'
  },
  async (request) => {
    await requireProtectedUser(request, 'job evaluation storage');
    const { evidence, evaluation, jobAd } = withPayloadValidation(() => ({
      evidence: normalizeRequestEvidence(request.data),
      evaluation: normalizeEvaluation(request.data?.evaluation),
      jobAd: normalizeJobAd(request.data?.jobAd, { requireMinimumDescription: true })
    }));

    const profile = evidence.questionnaireEvidence.profile;
    const profileId = profile.profile_id || 'default-profile';
    const evaluationId = evaluation.id || crypto.randomUUID();
    const evaluationWithId = { ...evaluation, id: evaluationId, profile_id: profileId };
    const profileRef = db.doc(`users/${request.auth.uid}/profiles/${profileId}`);
    await profileRef.set({
      profile: { ...profile, profile_id: profileId },
      answers: evidence.questionnaireEvidence.answers,
      resumeEvidence: evidence.resumeEvidence,
      updatedAt: FieldValue.serverTimestamp(),
      createdAt: FieldValue.serverTimestamp()
    }, { merge: true });
    await profileRef.collection('evaluations').doc(evaluationId).set({
      evaluation: evaluationWithId,
      jobAd: jobAd || {},
      createdAt: FieldValue.serverTimestamp()
    }, { merge: true });
    return evaluationWithId;
  }
);

exports.getUserEvaluations = onCall(
  {
    region: 'us-central1',
    invoker: 'public',
    enforceAppCheck: true,
    maxInstances: 1,
    timeoutSeconds: 30,
    memory: '256MiB'
  },
  async (request) => {
    await requireProtectedUser(request, 'loading saved evaluations');

    const profileSnapshot = await db.collection(`users/${request.auth.uid}/profiles`).limit(10).get();
    const evaluations = [];

    for (const profileDoc of profileSnapshot.docs) {
      const evaluationSnapshot = await profileDoc.ref
        .collection('evaluations')
        .orderBy('createdAt', 'desc')
        .limit(12)
        .get();

      evaluationSnapshot.forEach((evaluationDoc) => {
        const docData = evaluationDoc.data();
        const stored = docData?.evaluation;
        if (!stored) return;
        try {
          const relabeled = relabelEvaluation(stored, docData?.jobAd);
          evaluations.push(normalizeEvaluation({
            ...relabeled,
            id: stored.id || evaluationDoc.id,
            profile_id: stored.profile_id || profileDoc.id
          }));
        } catch (error) {
          console.warn('Skipped invalid saved evaluation', {
            uid: request.auth.uid,
            profileId: profileDoc.id,
            evaluationId: evaluationDoc.id,
            reason: error.message
          });
        }
      });
    }

    evaluations.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
    return { evaluations: evaluations.slice(0, 12) };
  }
);

exports.saveFeedback = onCall(
  {
    region: 'us-central1',
    invoker: 'public',
    enforceAppCheck: true,
    maxInstances: 1,
    timeoutSeconds: 30,
    memory: '256MiB'
  },
  async (request) => {
    await requireProtectedUser(request, 'feedback storage');
    const { profileId, evaluationId, value } = withPayloadValidation(() => normalizeFeedbackPayload(request.data));
    await db.collection(`users/${request.auth.uid}/profiles/${profileId}/feedback`).add({
      evaluationId: String(evaluationId),
      value: String(value),
      createdAt: FieldValue.serverTimestamp()
    });
    return { ok: true };
  }
);

exports.getAdminFeedbackSummary = onCall(
  {
    region: 'us-central1',
    invoker: 'public',
    enforceAppCheck: true,
    maxInstances: 1,
    timeoutSeconds: 30,
    memory: '256MiB'
  },
  async (request) => {
    await requireProtectedUser(request, 'admin dashboard access');
    requireAdmin(request);

    const snapshot = await db.collectionGroup('feedback').limit(500).get();
    const counts = {};
    const recent = [];

    snapshot.forEach((doc) => {
      const data = doc.data() || {};
      const value = String(data.value || 'unknown');
      counts[value] = (counts[value] || 0) + 1;
      recent.push({
        id: doc.id,
        value,
        evaluationId: String(data.evaluationId || ''),
        path: doc.ref.path,
        createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : null
      });
    });

    recent.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    return {
      total: snapshot.size,
      counts,
      recent: recent.slice(0, 25)
    };
  }
);

exports.evaluateJob = onCall(
  {
    region: 'us-central1',
    invoker: 'public',
    enforceAppCheck: true,
    maxInstances: 1,
    timeoutSeconds: 60,
    memory: '256MiB',
    secrets: [geminiApiKey]
  },
  async (request) => {
    return runCallableAction('Live evaluation', async () => {
      await requireProtectedUser(request, 'live evaluation', { consumeQuota: true });
      const { evidence, jobAd } = validateRequest(request.data);
      const report = await generatePlainGeminiJson(buildReportPrompt(evidence, jobAd), 2600, 'structured report');

      return withPayloadValidation(() => normalizeEvaluation({
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        jobTitle: jobAd.title,
        company: jobAd.company || 'Unknown company',
        ...report,
        assumptions: [
          ...(report.assumptions || []),
          'This live report is model-generated from the supplied profile and job ad, not a hiring prediction.'
        ]
      }));
    }, 'structured report');
  }
);

// Board payloads are public and change slowly. This callable runs on one
// instance (maxInstances: 1 below), so one warm instance can cache board
// responses briefly and rate-limit callers in memory. Cold starts reset
// both, which is acceptable for this anonymous pull: no model cost is
// involved, and paid-call quotas stay separate above.
const MATCH_CACHE_TTL_MS = 5 * 60 * 1000;
const MATCH_RATE_LIMIT = 10;
const MATCH_RATE_WINDOW_MS = 10 * 60 * 1000;
let cachedBoardResult = null;
let cachedBoardAt = 0;
const matchRateByUser = new Map();

function assertMatchRateLimit(uid) {
  const now = Date.now();
  if (matchRateByUser.size > 100) {
    for (const [key, hits] of matchRateByUser) {
      if (!hits.some((ts) => now - ts < MATCH_RATE_WINDOW_MS)) matchRateByUser.delete(key);
    }
  }
  const recent = (matchRateByUser.get(uid) || []).filter((ts) => now - ts < MATCH_RATE_WINDOW_MS);
  if (recent.length >= MATCH_RATE_LIMIT) {
    throw new HttpsError('resource-exhausted', 'Matching job searches are rate limited. Try again in a few minutes.');
  }
  recent.push(now);
  matchRateByUser.set(uid, recent);
}

async function fetchBoardsCached() {
  const now = Date.now();
  if (cachedBoardResult && now - cachedBoardAt < MATCH_CACHE_TTL_MS) {
    return cachedBoardResult;
  }
  const fetched = await fetchAshbyBoards();
  if (fetched.jobs.length > 0 || fetched.errors.length === 0) {
    cachedBoardResult = fetched;
    cachedBoardAt = now;
  }
  return fetched;
}

// Deterministic Ashby job discovery. Same inputs always produce the same
// shortlist: anonymous server-side GET of the public Ashby posting API,
// then pure rules in jobDiscovery/matcher.js. No Gemini call, no Firestore
// reads or writes, and no daily quota consumption, because no model runs.
// The client supplies its locally stored generated profile (the same
// profile evaluateJob receives), validated by the lenient matching
// normalizer so partial profiles degrade to fewer reasons instead of
// failing. Internal ranking points are stripped here: suggestions carry
// explainable workstyle reasons and cautions only, never a fit score.
exports.findMatchingJobs = onCall(
  {
    region: 'us-central1',
    invoker: 'public',
    enforceAppCheck: true,
    maxInstances: 1,
    timeoutSeconds: 30,
    memory: '256MiB'
  },
  async (request) => {
    await requireProtectedUser(request, 'Ashby job matching');
    assertMatchRateLimit(request.auth.uid);
    const profile = withPayloadValidation(() => normalizeMatchingProfile(request.data?.profile));

    let fetched;
    try {
      fetched = await fetchBoardsCached();
    } catch (error) {
      console.error('Ashby job fetch failed', error);
      throw new HttpsError('unavailable', 'Ashby job boards could not be loaded. Try again in a few minutes.');
    }

    const suggestions = matchJobs(profile, fetched.jobs).map((suggestion) => ({
      title: suggestion.title,
      companyName: suggestion.companyName,
      companyIdentifier: suggestion.companyIdentifier,
      location: suggestion.location,
      remoteStatus: suggestion.remoteStatus,
      employmentType: suggestion.employmentType,
      department: suggestion.department,
      datePosted: suggestion.datePosted,
      sourceUrl: suggestion.sourceUrl,
      applyUrl: suggestion.applyUrl,
      description: suggestion.description,
      descriptionTruncated: suggestion.descriptionTruncated,
      reasons: suggestion.reasons,
      cautions: suggestion.cautions
    }));

    return {
      suggestions,
      errors: fetched.errors.slice(0, 5),
      warnings: fetched.warnings.slice(0, 5),
      assumptions: [
        'Suggestions are ranked by deterministic workstyle and cognitive signals from your profile, with resume keyword overlap as a small tiebreaker only.',
        'This shortlist is not a fit score. Generate a report for a job to confirm fit with the live evaluator.'
      ]
    };
  }
);
