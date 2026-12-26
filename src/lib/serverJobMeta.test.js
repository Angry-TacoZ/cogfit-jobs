import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { inferJobMeta as inferClientJobMeta } from './jobMeta';

const require = createRequire(import.meta.url);
const { inferJobMeta, relabelEvaluation } = require('../../functions/jobMeta.js');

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
  'Data Analyst\nAcme Corp\nBuild reports for teams.\nSimilar jobs\nTitle: Principal Engineer\nCompany: OtherCo'
];

describe('server jobMeta agreement with client jobMeta', () => {
  it('infers the same title and company as the client implementation', () => {
    for (const text of corpus) {
      expect(inferJobMeta(text), text).toEqual(inferClientJobMeta(text));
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
      { jobTitle: 'About the job', company: 'Unknown company' },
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
});
