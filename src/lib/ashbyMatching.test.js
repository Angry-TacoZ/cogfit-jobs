import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const { fetchAshbyBoards } = require('../../functions/jobDiscovery/ashbyFetcher.js');
const { WEIGHTS, matchJobs } = require('../../functions/jobDiscovery/matcher.js');
const { PayloadValidationError, normalizeMatchingProfile } = require('../../functions/payloadValidation.js');

const profile = {
  target_role_families: ['AI workflow automation'],
  strongest_evidence: ['Built a Python document tool'],
  tools_and_skills: ['Python', 'SQL', 'Power BI'],
  energizers: ['ambiguous problems with ownership', 'root cause analysis', 'building workflow tools'],
  drainers: ['repetitive volume work', 'sales pressure', 'call queues', 'constant live meetings'],
  preferred_problem_structure: 'Ambiguous problems with clear goals, constraints, and ownership.',
  communication_preferences: ['writing', 'documentation', 'asynchronous updates'],
  interaction_limits: 'Moderate purposeful meetings, low tolerance for high-volume phone or live customer queues.',
  autonomy_needs: 'Needs ownership and direct context, not micromanaged task fragments.',
  negative_fit_patterns: ['quota pressure', 'support queues without authority'],
  hidden_costs: ['interaction load', 'repetitive context switching', 'unclear decision rights'],
  systems_thinking_score: {
    root_cause_depth: 5,
    system_mapping: 5,
    pattern_recognition: 5,
    failure_mode_awareness: 4,
    improvement_drive: 5,
    abstraction_ability: 4
  },
  confidence_score: 88
};

function makeJob(overrides = {}) {
  return {
    sourcePlatform: 'ashby',
    companyName: 'Ashby',
    companyIdentifier: 'Ashby',
    externalJobId: 'job-1',
    title: 'Workflow Specialist',
    location: 'Remote - US',
    remoteStatus: 'remote',
    employmentType: 'FullTime',
    department: 'Operations',
    description: '',
    applyUrl: 'https://jobs.ashbyhq.com/Ashby/job-1/application',
    sourceUrl: 'https://jobs.ashbyhq.com/Ashby/job-1',
    datePosted: '2026-01-01T00:00:00.000Z',
    ...overrides
  };
}

const workstyleRichDescription = [
  'You will own end-to-end workflow automation.',
  'Ambiguous problems, root cause analysis of systems, clear goals.',
  'Asynchronous written updates, deep focus blocks, flexible schedule.',
  'Cross-functional partners and process improvement work.'
].join(' ');

describe('deterministic Ashby matcher', () => {
  it('ranks a workstyle match above a resume-keyword-heavy job', () => {
    const workstyleJob = makeJob({
      externalJobId: 'workstyle-1',
      title: 'Systems Improver',
      description: workstyleRichDescription
    });
    const resumeJob = makeJob({
      externalJobId: 'resume-1',
      title: 'Python SQL Power BI Specialist',
      description: 'Python SQL Power BI dashboards. Flexible schedule. You will own small tasks. '.repeat(2)
    });

    const suggestions = matchJobs(profile, [resumeJob, workstyleJob]);

    expect(suggestions.map((suggestion) => suggestion.title)).toEqual([
      'Systems Improver',
      'Python SQL Power BI Specialist'
    ]);
    const workstyleSuggestion = suggestions[0];
    expect(workstyleSuggestion.workstylePoints).toBeGreaterThan(workstyleSuggestion.resumePoints);
    expect(workstyleSuggestion.reasons.some((reason) => reason.includes('Ownership'))).toBe(true);
  });

  it('caps resume overlap at a small tiebreaker', () => {
    const toolHeavyProfile = {
      ...profile,
      tools_and_skills: ['Python', 'SQL', 'Power BI', 'JavaScript', 'React', 'Firebase', 'Ruby', 'Java']
    };
    const job = makeJob({
      description: 'You will own end-to-end tasks with asynchronous updates. Python SQL Power BI JavaScript React Firebase Ruby Java. '.repeat(2)
    });

    const [suggestion] = matchJobs(toolHeavyProfile, [job]);
    const maxPositiveWorkstyle = WEIGHTS.autonomyMatch + WEIGHTS.asyncMatch + WEIGHTS.ambiguityMatch
      + WEIGHTS.structureMatch + WEIGHTS.deepWorkMatch + WEIGHTS.scheduleFlexMatch
      + WEIGHTS.collaborationMatch + WEIGHTS.systemsMatch + WEIGHTS.energizerCap;

    expect(suggestion.resumePoints).toBe(WEIGHTS.resumeCap);
    expect(WEIGHTS.resumeCap * 4).toBeLessThanOrEqual(maxPositiveWorkstyle);
  });

  it('demotes a job with a negative signal and adds a caution', () => {
    const cleanJob = makeJob({
      externalJobId: 'clean-1',
      title: 'Workflow Analyst',
      sourceUrl: 'https://jobs.ashbyhq.com/Ashby/clean-1',
      applyUrl: 'https://jobs.ashbyhq.com/Ashby/clean-1/application',
      description: 'You will own end-to-end ambiguous workflow systems work with asynchronous written documentation. '.repeat(2)
    });
    const pressuredJob = makeJob({
      externalJobId: 'pressured-1',
      title: 'Workflow Analyst',
      sourceUrl: 'https://jobs.ashbyhq.com/Ashby/pressured-1',
      applyUrl: 'https://jobs.ashbyhq.com/Ashby/pressured-1/application',
      description: 'You will own end-to-end ambiguous workflow systems work with asynchronous written documentation. '.repeat(2) + 'Quota pressure is part of the role.'
    });

    const suggestions = matchJobs(profile, [pressuredJob, cleanJob]);

    expect(suggestions).toHaveLength(2);
    expect(suggestions[0].sourceUrl).toContain('clean-1');
    expect(suggestions[1].sourceUrl).toContain('pressured-1');
    expect(suggestions[1].score).toBeLessThan(suggestions[0].score);
    expect(suggestions[1].cautions.some((caution) => caution.includes('Caution'))).toBe(true);
    expect(suggestions[0].cautions).toEqual([]);
  });

  it('breaks score ties by newest date, then title ascending', () => {
    const description = 'You will own end-to-end workflow automation with asynchronous documentation. '.repeat(2);
    const alpha = makeJob({ externalJobId: 'alpha', title: 'Alpha Role', description });
    const beta = makeJob({ externalJobId: 'beta', title: 'Beta Role', description });
    const gammaNewer = makeJob({
      externalJobId: 'gamma',
      title: 'Gamma Role',
      description,
      datePosted: '2026-06-01T00:00:00.000Z'
    });

    const suggestions = matchJobs(profile, [beta, gammaNewer, alpha]);

    expect(suggestions.map((suggestion) => suggestion.title)).toEqual(['Gamma Role', 'Alpha Role', 'Beta Role']);
  });

  it('returns deterministic results for repeated runs on the same inputs', () => {
    const jobs = [
      makeJob({ externalJobId: 'one', description: workstyleRichDescription }),
      makeJob({ externalJobId: 'two', title: 'Another Role', description: 'You will own end-to-end workflow automation with asynchronous documentation.' })
    ];

    expect(matchJobs(profile, jobs)).toEqual(matchJobs(profile, jobs));
  });

  it('caps suggestions at 10', () => {
    const jobs = Array.from({ length: 12 }, (_, index) => makeJob({
      externalJobId: `cap-${index}`,
      title: `Role ${index}`,
      description: 'You will own end-to-end workflow automation with asynchronous documentation. '.repeat(2)
    }));

    expect(matchJobs(profile, jobs)).toHaveLength(10);
  });

  it('handles missing profile fields without fabricating matches', () => {
    const job = makeJob({ description: workstyleRichDescription });

    expect(matchJobs({}, [job])).toEqual([]);
    expect(matchJobs(null, [job])).toEqual([]);
    expect(matchJobs(profile, null)).toEqual([]);
    expect(matchJobs(profile, [{}])).toEqual([]);
    expect(matchJobs(profile, [{ title: 'Autonomy-heavy role' }])).toEqual([]);
  });

  it('suggests from a partial profile with fewer reasons', () => {
    const partialProfile = { autonomy_needs: 'Needs ownership and autonomy, not micromanagement.' };
    const job = makeJob({ description: 'You will own end-to-end outcomes independently. '.repeat(3) });

    const suggestions = matchJobs(partialProfile, [job]);

    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].reasons).toHaveLength(1);
    expect(suggestions[0].cautions).toEqual([]);
  });

  it('does not fabricate energizer reasons from scattered tokens', () => {
    const scatteredProfile = { energizers: ['root cause analysis'] };
    const job = makeJob({
      description: 'Data analysis role. Rooted in collaboration values. Cause-related marketing. '.repeat(3)
    });

    expect(matchJobs(scatteredProfile, [job])).toEqual([]);
  });

  it('does not invert negated autonomy or async preferences', () => {
    const negatedAutonomy = {
      autonomy_needs: 'I do not want autonomy or ownership. Prefer closely supervised work.'
    };
    const autonomyJob = makeJob({
      description: 'You will own end-to-end outcomes with full autonomy and independent decision rights. '.repeat(2)
    });
    const negatedAsync = {
      communication_preferences: ['live phone calls, dislikes writing']
    };
    const asyncJob = makeJob({
      description: 'Asynchronous written updates and documentation-first communication. '.repeat(3)
    });

    expect(matchJobs(negatedAutonomy, [autonomyJob])).toEqual([]);
    expect(matchJobs(negatedAsync, [asyncJob])).toEqual([]);
  });

  it('does not treat high live tolerance as a low tolerance caution', () => {
    const tolerantProfile = { interaction_limits: 'High tolerance for live meetings and phone queues.' };
    const liveJob = makeJob({
      description: 'High-volume live calls and phone queues with back-to-back meetings every day. '.repeat(2)
    });

    expect(matchJobs(tolerantProfile, [liveJob])).toEqual([]);
  });

  it('does not derive deep work or schedule flexibility from unrelated fields', () => {
    const drainerOnly = { drainers: ['repetitive context switching'] };
    const deepJob = makeJob({ description: 'Deep focus blocks and heads-down time. '.repeat(4) });
    const asyncOnly = { communication_preferences: ['asynchronous updates'] };
    const flexJob = makeJob({ description: 'Flexible schedule with work on your own hours. '.repeat(3) });

    expect(matchJobs(drainerOnly, [deepJob])).toEqual([]);
    expect(matchJobs(asyncOnly, [flexJob])).toEqual([]);
  });

  it('requires more than one systems signal and a reportable description length', () => {
    const systemsProfile = {
      systems_thinking_score: {
        root_cause_depth: 5,
        system_mapping: 5,
        pattern_recognition: 5,
        failure_mode_awareness: 5,
        improvement_drive: 5,
        abstraction_ability: 5
      }
    };
    const systemsOnly = makeJob({ title: 'Generalist Role', description: 'Firm systems experience required. '.repeat(5) });
    const autonomyBase = 'You will own end-to-end outcomes independently with full autonomy. ';
    const desc120 = (autonomyBase.repeat(3)).slice(0, 120);
    const desc119 = desc120.slice(0, 119);

    expect(matchJobs(systemsProfile, [systemsOnly])).toEqual([]);
    expect(matchJobs(profile, [makeJob({ description: desc119 })])).toEqual([]);
    expect(matchJobs(profile, [makeJob({ description: desc120 })])).toHaveLength(1);
  });

  it('reads negated and qualified preference phrasings per clause', () => {
    const autonomyJob = makeJob({
      description: 'You will own end-to-end outcomes with full autonomy and independent decision rights. '.repeat(2)
    });
    const asyncJob = makeJob({
      description: 'Asynchronous written updates and documentation-first communication. '.repeat(3)
    });
    const deepJob = makeJob({
      description: 'Deep focus blocks and heads-down time for focused work. '.repeat(3)
    });
    const ambiguityJob = makeJob({
      description: 'Ambiguous problems with open-ended undefined scope. '.repeat(3)
    });
    const reasonIncludes = (suggestions, text) =>
      suggestions.some((suggestion) => suggestion.reasons.some((reason) => reason.includes(text)));

    expect(
      reasonIncludes(
        matchJobs({ autonomy_needs: 'Not micromanaged; thrives on autonomy, ownership, and independent work.' }, [autonomyJob]),
        'Ownership'
      )
    ).toBe(true);
    expect(
      matchJobs({ autonomy_needs: 'Ownership is not for me; step-by-step guidance is best' }, [autonomyJob])
    ).toEqual([]);
    expect(
      reasonIncludes(
        matchJobs({ autonomy_needs: 'Does not want micromanagement. Needs autonomy and ownership.' }, [autonomyJob]),
        'Ownership'
      )
    ).toBe(true);
    expect(
      reasonIncludes(
        matchJobs(
          {
            communication_preferences: ['asynchronous written updates'],
            interaction_limits: 'Enjoys meetings and live discussions.'
          },
          [asyncJob]
        ),
        'Asynchronous'
      )
    ).toBe(true);
    expect(
      reasonIncludes(
        matchJobs({ communication_preferences: ['Prefers asynchronous written updates, not live meetings'] }, [asyncJob]),
        'Asynchronous'
      )
    ).toBe(true);
    expect(
      reasonIncludes(matchJobs({ energizers: ['not shallow work; deep focus blocks energize me'] }, [deepJob]), 'deep individual work')
    ).toBe(true);
    expect(
      reasonIncludes(
        matchJobs({ preferred_problem_structure: 'No rigid structure needed; ambiguous problems suit me' }, [ambiguityJob]),
        'Ambigu'
      )
    ).toBe(true);
    expect(
      matchJobs({ autonomy_needs: "Autonomy isn't wanted here. Routine tasks suit me best." }, [autonomyJob])
    ).toEqual([]);
    expect(
      matchJobs({ autonomy_needs: 'Autonomy is never wanted here. Routine tasks suit me best.' }, [autonomyJob])
    ).toEqual([]);
    expect(
      matchJobs(
        { preferred_problem_structure: "Ambiguity isn't wanted here; prefers clear goals and defined process" },
        [ambiguityJob]
      ).some((suggestion) => suggestion.reasons.some((reason) => reason.includes('Ambiguous problem signals')))
    ).toBe(false);
    expect(
      matchJobs(
        { autonomy_needs: 'Autonomy in most cross-functional product engineering teams is not wanted. Routine tasks suit me best.' },
        [autonomyJob]
      )
    ).toEqual([]);
    expect(
      reasonIncludes(
        matchJobs({ autonomy_needs: 'Autonomy matters and micromanagement is not wanted.' }, [autonomyJob]),
        'Ownership'
      )
    ).toBe(true);
    expect(
      matchJobs(
        { autonomy_needs: 'Autonomy and ownership are not wanted here. Routine tasks suit me best.' },
        [autonomyJob]
      )
    ).toEqual([]);
    expect(
      matchJobs(
        { autonomy_needs: 'Ownership and autonomy are never wanted here. Routine tasks suit me best.' },
        [autonomyJob]
      )
    ).toEqual([]);
    expect(
      matchJobs(
        { autonomy_needs: 'Autonomy in research and product teams is not wanted here. Routine tasks suit me best.' },
        [autonomyJob]
      )
    ).toEqual([]);
  });

  it('reads post-keyword negations without stem or clause-mate traps', () => {
    const autonomyJob = makeJob({
      description: 'You will own end-to-end outcomes with full autonomy and independent decision rights. '.repeat(2)
    });
    const ambiguityJob = makeJob({
      description: 'Ambiguous problems with open-ended undefined scope. '.repeat(3)
    });
    const reasonIncludes = (suggestions, text) =>
      suggestions.some((suggestion) => suggestion.reasons.some((reason) => reason.includes(text)));

    expect(
      matchJobs({ autonomy_needs: 'Autonomy is not wanted here. Routine tasks suit me best.' }, [autonomyJob])
    ).toEqual([]);
    expect(
      matchJobs(
        { preferred_problem_structure: 'Ambiguity is not for me; prefers clear goals and defined process' },
        [ambiguityJob]
      ).some((suggestion) => suggestion.reasons.some((reason) => reason.includes('Ambiguous problem signals')))
    ).toBe(false);
    expect(
      reasonIncludes(
        matchJobs({ autonomy_needs: 'Ownership is not micromanaged here; thrives on autonomy' }, [autonomyJob]),
        'Ownership'
      )
    ).toBe(true);
    expect(
      reasonIncludes(
        matchJobs({ autonomy_needs: 'Promotes ownership and avoids micromanagement' }, [autonomyJob]),
        'Ownership'
      )
    ).toBe(true);
  });

  it('credits short resume tools by word boundary', () => {
    const shortToolProfile = {
      autonomy_needs: 'Needs ownership and autonomy.',
      tools_and_skills: ['SQL', 'Go', 'Java', 'C++']
    };
    const shortToolJob = makeJob({
      description: 'You will own end-to-end outcomes. SQL, Go, Java and C++ daily work with the team on internal tools. We are a distributed team focused on reliable delivery. '.repeat(2)
    });

    const suggestions = matchJobs(shortToolProfile, [shortToolJob]);

    expect(suggestions).toHaveLength(1);
    expect(suggestions[0].resumePoints).toBe(4);
  });

  it('ranks by workstyle points before resume tiebreaker points', () => {
    const ambiguityProfile = {
      ...profile,
      energizers: ['collaborating with partners'],
      preferred_problem_structure: 'Ambiguous problems with no defined process.'
    };
    const ambiguityJob = makeJob({
      externalJobId: 'ambiguity-1',
      title: 'Ambiguity Role',
      sourceUrl: 'https://jobs.ashbyhq.com/Ashby/ambiguity-1',
      description: 'Ambiguous problems with open-ended undefined scope and figure-it-out work. '.repeat(2)
    });
    const collabResumeJob = makeJob({
      externalJobId: 'collab-1',
      title: 'Collab Resume Role',
      sourceUrl: 'https://jobs.ashbyhq.com/Ashby/collab-1',
      description: 'Cross-functional partner collaboration with stakeholders. Python SQL React Firebase Ruby Java. '.repeat(2)
    });

    const suggestions = matchJobs(ambiguityProfile, [collabResumeJob, ambiguityJob]);

    expect(suggestions.map((suggestion) => suggestion.title)).toEqual(['Ambiguity Role', 'Collab Resume Role']);
  });
});

function ashbyPayloadJob(overrides = {}) {
  return {
    id: 'ashby-job-1',
    title: 'AI Evaluation Coordinator',
    department: 'Responsible AI',
    team: 'Responsible AI',
    location: 'United States',
    employmentType: 'FullTime',
    publishedAt: '2026-07-09T15:30:00Z',
    isListed: true,
    isRemote: true,
    workplaceType: 'Remote',
    descriptionPlain: 'Evaluation, source grounding, governance, and analytics.',
    jobUrl: 'https://jobs.ashbyhq.com/Ashby/ashby-job-1',
    applyUrl: 'https://jobs.ashbyhq.com/Ashby/ashby-job-1/application',
    ...overrides
  };
}

function fakeResponse(payload, { ok = true, status = 200 } = {}) {
  return { ok, status, json: async () => payload };
}

const ashbyBoard = { companyName: 'Ashby', companyIdentifier: 'Ashby' };

describe('Ashby fetcher', () => {
  it('normalizes a successful board response and skips unlisted postings', async () => {
    const fetchImpl = async () => fakeResponse({
      jobs: [
        ashbyPayloadJob(),
        ashbyPayloadJob({ id: 'unlisted-1', isListed: false, jobUrl: 'https://jobs.ashbyhq.com/Ashby/unlisted-1', applyUrl: 'https://jobs.ashbyhq.com/Ashby/unlisted-1/application' }),
        { id: 'bad-1', title: 'Missing URLs' }
      ]
    });

    const result = await fetchAshbyBoards({ boards: [ashbyBoard], fetchImpl });

    expect(result.errors).toEqual([]);
    expect(result.jobs).toHaveLength(1);
    expect(result.jobs[0]).toMatchObject({ externalJobId: 'ashby-job-1', remoteStatus: 'remote' });
    expect(result.warnings).toHaveLength(1);
  });

  it('isolates a per-board HTTP failure from healthy boards', async () => {
    const fetchImpl = async (url) => (url.includes('BrokenBoard')
      ? fakeResponse({}, { ok: false, status: 500 })
      : fakeResponse({ jobs: [ashbyPayloadJob()] }));

    const result = await fetchAshbyBoards({
      boards: [ashbyBoard, { companyName: 'Broken', companyIdentifier: 'BrokenBoard' }],
      fetchImpl
    });

    expect(result.jobs).toHaveLength(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].companyIdentifier).toBe('BrokenBoard');
    expect(result.errors[0].message).toContain('HTTP 500');
  });

  it('reports malformed payloads and invalid JSON as board errors', async () => {
    const malformed = await fetchAshbyBoards({
      boards: [ashbyBoard],
      fetchImpl: async () => fakeResponse({ nope: true })
    });
    const invalidJson = await fetchAshbyBoards({
      boards: [ashbyBoard],
      fetchImpl: async () => ({ ok: true, status: 200, json: async () => { throw new Error('bad json'); } })
    });

    expect(malformed.jobs).toEqual([]);
    expect(malformed.errors).toHaveLength(1);
    expect(malformed.errors[0].message).toContain('jobs list');
    expect(invalidJson.errors[0].message).toContain('invalid JSON');
  });

  it('dedupes jobs that appear on more than one board', async () => {
    const fetchImpl = async () => fakeResponse({
      jobs: [
        ashbyPayloadJob(),
        ashbyPayloadJob({ id: 'ashby-job-2', title: 'Second Role', jobUrl: 'https://jobs.ashbyhq.com/Ashby/ashby-job-2', applyUrl: 'https://jobs.ashbyhq.com/Ashby/ashby-job-2/application' })
      ]
    });

    const result = await fetchAshbyBoards({
      boards: [ashbyBoard, { companyName: 'Second', companyIdentifier: 'SecondBoard' }],
      fetchImpl
    });

    expect(result.jobs.map((job) => job.externalJobId)).toEqual(['ashby-job-1', 'ashby-job-2']);
  });

  it('caps the board list at five requests', async () => {
    let calls = 0;
    const fetchImpl = async () => {
      calls += 1;
      return fakeResponse({ jobs: [] });
    };
    const boards = Array.from({ length: 7 }, (_, index) => ({
      companyName: `Board ${index}`,
      companyIdentifier: `Board${index}`
    }));

    await fetchAshbyBoards({ boards, fetchImpl });

    expect(calls).toBe(5);
  });

  it('enforces a streamed response byte cap', async () => {
    const fetchImpl = async () => ({
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read: async () => ({ done: false, value: new Uint8Array(64) })
        })
      },
      json: async () => ({ jobs: [ashbyPayloadJob()] })
    });

    const result = await fetchAshbyBoards({ boards: [ashbyBoard], fetchImpl, maxResponseBytes: 32 });

    expect(result.jobs).toEqual([]);
    expect(result.errors[0].message).toContain('size limit');
  });

  it('labels an abort during body read as a timeout', async () => {
    const abortError = new Error('aborted');
    abortError.name = 'AbortError';
    const fetchImpl = async () => ({
      ok: true,
      status: 200,
      body: {
        getReader: () => ({
          read: async () => { throw abortError; }
        })
      },
      json: async () => ({ jobs: [] })
    });

    const result = await fetchAshbyBoards({ boards: [ashbyBoard], fetchImpl });

    expect(result.jobs).toEqual([]);
    expect(result.errors[0].message).toContain('timed out');
  });

  it('skips string-false unlisted postings and non-Ashby source urls', async () => {
    const fetchImpl = async () => fakeResponse({
      jobs: [
        ashbyPayloadJob({ id: 'listed-1', isListed: 'false', jobUrl: 'https://jobs.ashbyhq.com/Ashby/listed-1' }),
        ashbyPayloadJob({ id: 'listed-2', isListed: 'False', jobUrl: 'https://jobs.ashbyhq.com/Ashby/listed-2' }),
        ashbyPayloadJob({ id: 'evil-1', jobUrl: 'https://evil.example/Ashby/evil-1', applyUrl: 'https://evil.example/apply' }),
        ashbyPayloadJob({ id: 'good-1', jobUrl: 'https://jobs.ashbyhq.com/Ashby/good-1' })
      ]
    });

    const result = await fetchAshbyBoards({ boards: [ashbyBoard], fetchImpl });

    expect(result.jobs.map((job) => job.externalJobId)).toEqual(['good-1']);
    expect(result.warnings.some((warning) => warning.includes('non-Ashby'))).toBe(true);
  });

  it('labels an abort from the json fallback as a timeout', async () => {
    const abortError = new Error('aborted');
    abortError.name = 'AbortError';
    const fetchImpl = async () => ({
      ok: true,
      status: 200,
      json: async () => { throw abortError; }
    });

    const result = await fetchAshbyBoards({ boards: [ashbyBoard], fetchImpl });

    expect(result.jobs).toEqual([]);
    expect(result.errors[0].message).toContain('timed out');
  });

  it('warns when the per-board job slice truncates results', async () => {
    const manyJobs = Array.from({ length: 101 }, (_, index) => ashbyPayloadJob({
      id: `job-${index}`,
      jobUrl: `https://jobs.ashbyhq.com/Ashby/job-${index}`,
      applyUrl: `https://jobs.ashbyhq.com/Ashby/job-${index}/application`
    }));
    const fetchImpl = async () => fakeResponse({ jobs: manyJobs });

    const result = await fetchAshbyBoards({ boards: [ashbyBoard], fetchImpl });

    expect(result.jobs).toHaveLength(100);
    expect(result.warnings.some((warning) => warning.includes('100'))).toBe(true);
  });
});

describe('matching profile validation', () => {
  it('accepts partial profiles with empty defaults', () => {
    const normalized = normalizeMatchingProfile({ autonomy_needs: 'Needs ownership.' });

    expect(normalized.autonomy_needs).toBe('Needs ownership.');
    expect(normalized.energizers).toEqual([]);
    expect(normalized.systems_thinking_score.root_cause_depth).toBe(0);
    expect(normalized.confidence_score).toBe(0);
  });

  it('rejects non-object and oversized profiles', () => {
    expect(() => normalizeMatchingProfile(null)).toThrow(PayloadValidationError);
    expect(() => normalizeMatchingProfile([])).toThrow(PayloadValidationError);
    expect(() => normalizeMatchingProfile({
      energizers: Array.from({ length: 10 }, () => 'x'.repeat(2000))
    })).toThrow(PayloadValidationError);
  });

  it('caps arrays, truncates long items, clamps scores, and drops unknown fields', () => {
    const normalized = normalizeMatchingProfile({
      tools_and_skills: [...Array.from({ length: 24 }, (_, index) => `Tool${index}`), 'y'.repeat(900)],
      systems_thinking_score: { root_cause_depth: 9, system_mapping: -2 },
      confidence_score: 140,
      unsupported_field: 'drop me'
    });

    expect(normalized.tools_and_skills).toHaveLength(20);
    expect(normalized.systems_thinking_score.root_cause_depth).toBe(5);
    expect(normalized.systems_thinking_score.system_mapping).toBe(0);
    expect(normalized.confidence_score).toBe(100);
    expect(normalized).not.toHaveProperty('unsupported_field');
  });

  it('drops wrong-type fields instead of failing the whole profile', () => {
    const normalized = normalizeMatchingProfile({
      energizers: 'deep focus',
      tools_and_skills: ['Python', 42, 'SQL'],
      autonomy_needs: 42
    });

    expect(normalized.energizers).toEqual([]);
    expect(normalized.tools_and_skills).toEqual(['Python', 'SQL']);
    expect(normalized.autonomy_needs).toBe('');
  });

  it('defaults a non-object systems score to zeros instead of failing', () => {
    const normalized = normalizeMatchingProfile({ systems_thinking_score: 'x' });

    expect(normalized.systems_thinking_score).toEqual({
      root_cause_depth: 0,
      system_mapping: 0,
      pattern_recognition: 0,
      failure_mode_awareness: 0,
      improvement_drive: 0,
      abstraction_ability: 0
    });
  });
});
