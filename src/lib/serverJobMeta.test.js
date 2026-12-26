import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { formatEvaluationLabel as formatClientLabel, inferJobMeta as inferClientJobMeta } from './jobMeta';

const require = createRequire(import.meta.url);
const { formatEvaluationLabel, inferJobMeta, relabelEvaluation } = require('../../functions/jobMeta.js');

const corpus = [
  'Job Title: Senior Data Engineer\nCompany: Acme Corp\nBuild data pipelines.',
  'Senior Data Engineer at Acme Corp\nRemote friendly role.',
  'We use cookies to improve your experience.\nPosted 3 days ago\nData Analyst\nAcme Corp\nBuild reports.',
  'Join our team at Acme Corp\nSenior Data Engineer\nBuild pipelines.',
  'Barista at Blue Bottle Coffee\nServe drinks.',
  'Data Analyst - Full-time\nBuild reports.',
  'Acme Corp is hiring a Senior Analyst to join our team. Apply today.',
  'Senior Engineer ($120,000 per year)\nAcme Corp\nBuild platforms.',
  'About the job at Railbookers, we believe that the best audits start with curiosity.\nRailbookers is hiring an Internal Auditor to test controls.',
  'About Quantiphi\nCareers\nStaff Internal Auditor\nAudit financial records and controls.',
  'Job details:\nQuantiphi\nStaff Internal Auditor\nAudit financial records and controls.',
  'Data Analyst\nAcme Corp\nBuild reports for teams.\nSimilar jobs\nTitle: Principal Engineer\nCompany: OtherCo',
  'Quantiphi\nInternal Auditor\nAudit records.',
  'About us\nStaff Internal Auditor\nAudit records.',
  'Build Something Great\nStaff Internal Auditor\nAudit records.',
  'Job Title\nStaff Internal Auditor\nCompany\nQuantiphi\nAudit records.',
  'Job Details: Staff Internal Auditor\nQuantiphi\nAudit records.',
  'Internal Auditor\nMembers 1st\nAudit records.',
  'About the job at Railbookers, we believe that the best audits start with curiosity.\nInternal Auditor\nAudit records.',
  'Job Title - Senior Data Engineer\nCompany - Acme Corp\nBuild pipelines.',
  'Barista at Blue Bottle Coffee\nServe drinks.',
  'Senior Engineer at 3M\nBuild platforms.',
  'Senior Engineer at atlassian\nBuild platforms.',
  'Data Analyst - Full-time\nBuild reports.',
  'Program Manager | Remote (US)\nRun programs.',
  'Senior Engineer ($120,000 per year)\nAcme Corp\nBuild platforms.',
  ["UX Researcher", 'Acme Corp', "What you'll do", 'Experience with data pipelines and SQL dashboards'].join('\n'),
  'Senior Data Engineer\nPartner with managers at Bright Co\nBuild pipelines.'
];

describe('server jobMeta agreement with client jobMeta', () => {
  it('infers the same title and company as the client implementation', () => {
    for (const text of corpus) {
      expect(inferJobMeta(text), text).toEqual(inferClientJobMeta(text));
    }
  });
});

describe('server formatEvaluationLabel agreement', () => {
  it('formats the same labels as the client implementation', () => {
    const evaluations = [
      { jobTitle: 'Senior Data Engineer', company: 'Acme Corp', createdAt: '2026-12-04T15:30:00.000Z' },
      {},
      { jobTitle: 'Senior Engineer - Acme', company: 'Acme', createdAt: '2026-01-02T00:00:00.000Z' },
      { jobTitle: Array(20).fill('Word').join(' '), company: 'Acme' },
      { jobTitle: 'Engineer', company: Array(10).fill('Word').join(' ') }
    ];

    for (const evaluation of evaluations) {
      expect(formatEvaluationLabel(evaluation)).toBe(formatClientLabel(evaluation));
    }
  });
});

describe('relabelEvaluation', () => {
  it('re-derives title and company for an old first-line extraction', () => {
    const evaluation = relabelEvaluation(
      { jobTitle: 'Job details', company: 'Unknown company' },
      { description: 'Job details\nStaff Internal Auditor\nQuantiphi\nAudit financial records and controls.' }
    );

    expect(evaluation.jobTitle).toBe('Staff Internal Auditor');
    expect(evaluation.company).toBe('Quantiphi');
  });

  it('re-derives title and company for an About the job extraction', () => {
    const evaluation = relabelEvaluation(
      {
        jobTitle: 'About the job at Railbookers, we believe that the best audits start with curiosity.',
        company: 'Unknown company'
      },
      {
        description: [
          'About the job at Railbookers, we believe that the best audits start with curiosity.',
          'Railbookers is hiring an Internal Auditor to test controls.'
        ].join('\n')
      }
    );

    expect(evaluation.jobTitle).toBe('Internal Auditor');
    expect(evaluation.company).toBe('Railbookers');
  });

  it('removes a Position label prefix from an old extraction', () => {
    const evaluation = relabelEvaluation(
      { jobTitle: 'Position: Staff Internal Auditor', company: 'Unknown company' },
      { description: 'Position: Staff Internal Auditor\nQuantiphi\nAudit financial records and controls.' }
    );

    expect(evaluation.jobTitle).toBe('Staff Internal Auditor');
    expect(evaluation.company).toBe('Quantiphi');
  });

  it('preserves a manually set title and known company', () => {
    const evaluation = relabelEvaluation(
      { jobTitle: 'My Custom Title', company: 'Acme Corp' },
      { description: 'Senior Engineer\nOtherCo\nBuild platforms.' }
    );

    expect(evaluation.jobTitle).toBe('My Custom Title');
    expect(evaluation.company).toBe('Acme Corp');
  });

  it('fills an unknown company without changing a manual title', () => {
    const evaluation = relabelEvaluation(
      { jobTitle: 'My Custom Title', company: 'Unknown company' },
      { description: 'Senior Engineer\nOtherCo\nBuild platforms.' }
    );

    expect(evaluation.jobTitle).toBe('My Custom Title');
    expect(evaluation.company).toBe('OtherCo');
  });

  it('leaves the evaluation unchanged without a stored job description', () => {
    const evaluation = relabelEvaluation(
      { jobTitle: 'About the job', company: 'Unknown company' },
      {}
    );

    expect(evaluation.jobTitle).toBe('About the job');
    expect(evaluation.company).toBe('Unknown company');
  });

  it('preserves a plausible title that equals the first line', () => {
    const evaluation = relabelEvaluation(
      { jobTitle: 'Auditor', company: 'Quantiphi' },
      {
        description: "Auditor\nQuantiphi\nWhat you'll do\nAnalyze security data and build dashboards for audit teams"
      }
    );

    expect(evaluation.jobTitle).toBe('Auditor');
    expect(evaluation.company).toBe('Quantiphi');
  });

  it('preserves a manually kept first-line title over a later label', () => {
    const evaluation = relabelEvaluation(
      { jobTitle: 'Senior Engineer', company: 'Acme Corp' },
      { description: 'Senior Engineer\nTitle: Platform Engineer\nBuild platforms.' }
    );

    expect(evaluation.jobTitle).toBe('Senior Engineer');
    expect(evaluation.company).toBe('Acme Corp');
  });

  it('preserves manual titles that look junk-like', () => {
    const manualTitles = [
      'Vice President of Global Customer Success and Strategic Partnerships for Enterprise Accounts EMEA',
      'Data Analyst, U.S.',
      'About Face Customer Support Specialist'
    ];

    for (const jobTitle of manualTitles) {
      const evaluation = relabelEvaluation(
        { jobTitle, company: 'Acme Corp' },
        { description: 'Senior Engineer\nOtherCo\nBuild platforms.' }
      );

      expect(evaluation.jobTitle, jobTitle).toBe(jobTitle);
      expect(evaluation.company, jobTitle).toBe('Acme Corp');
    }
  });

  it('never overwrites a known company', () => {
    const evaluation = relabelEvaluation(
      {
        jobTitle: 'About the job at Railbookers, we believe that the best audits start with curiosity.',
        company: 'Railbookers'
      },
      {
        description: [
          'About the job at Railbookers, we believe that the best audits start with curiosity.',
          'Internal Auditor',
          'Chicago',
          'Audit records.'
        ].join('\n')
      }
    );

    expect(evaluation.jobTitle).toBe('Internal Auditor');
    expect(evaluation.company).toBe('Railbookers');
  });

  it('does not preserve a bare label or tagline as a plausible title', () => {
    const labelCases = [
      {
        stored: { jobTitle: 'Job Title', company: 'Quantiphi' },
        description: 'Job Title\nStaff Internal Auditor\nQuantiphi\nAudit records.'
      },
      {
        stored: { jobTitle: 'Join Our Team', company: 'Quantiphi' },
        description: 'Join Our Team\nStaff Internal Auditor\nQuantiphi\nAudit records.'
      }
    ];

    for (const { stored, description } of labelCases) {
      const evaluation = relabelEvaluation(stored, { description });

      expect(evaluation.jobTitle, stored.jobTitle).toBe('Staff Internal Auditor');
      expect(evaluation.company, stored.jobTitle).toBe('Quantiphi');
    }
  });

  it('preserves low-scoring plausible manual titles that equal the first line', () => {
    const manualTitles = ['Building Services Night Supervisor', 'gardener'];

    for (const jobTitle of manualTitles) {
      const evaluation = relabelEvaluation(
        { jobTitle, company: 'Acme Corp' },
        { description: `${jobTitle}\nAcme Corp\nSenior Engineer\nOtherCo\nBuild platforms.` }
      );

      expect(evaluation.jobTitle, jobTitle).toBe(jobTitle);
      expect(evaluation.company, jobTitle).toBe('Acme Corp');
    }
  });

  it('does not fill the company with the stored title itself', () => {
    const evaluation = relabelEvaluation(
      { jobTitle: 'Senior Engineer', company: 'Unknown company' },
      { description: 'Senior Engineer\nTitle: Platform Engineer\nBuild platforms.' }
    );

    expect(evaluation.jobTitle).toBe('Senior Engineer');
    expect(evaluation.company).toBe('Unknown company');
  });

  it('fills a company written as a lowercase unknown variant', () => {
    const evaluation = relabelEvaluation(
      { jobTitle: 'My Custom Title', company: 'unknown company' },
      { description: 'Senior Engineer\nOtherCo\nBuild platforms.' }
    );

    expect(evaluation.jobTitle).toBe('My Custom Title');
    expect(evaluation.company).toBe('OtherCo');
  });
});
