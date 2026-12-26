import { describe, expect, it } from 'vitest';
import { formatEvaluationLabel, inferJobMeta } from './jobMeta';

describe('inferJobMeta', () => {
  it('reads labeled title and company lines instead of the first line', () => {
    const text = [
      'We use cookies to improve your experience on this site.',
      'Job Title: Senior Data Engineer',
      'Company: Acme Corp',
      'Build data pipelines and warehouse models.'
    ].join('\n');

    expect(inferJobMeta(text)).toEqual({
      title: 'Senior Data Engineer',
      company: 'Acme Corp'
    });
  });

  it('splits a first line in the form Title at Company', () => {
    const text = 'Senior Data Engineer at Acme Corp\nRemote friendly role building pipelines.';

    expect(inferJobMeta(text)).toEqual({
      title: 'Senior Data Engineer',
      company: 'Acme Corp'
    });
  });

  it('splits a first line in the form Title - Company', () => {
    const text = 'Product Designer - Bright Co\nDesign customer workflows.';

    expect(inferJobMeta(text)).toEqual({
      title: 'Product Designer',
      company: 'Bright Co'
    });
  });

  it('splits a first line in the form Title | Company', () => {
    const text = 'Support Specialist | PromptReach Growth\nAnswer customer chats.';

    expect(inferJobMeta(text)).toEqual({
      title: 'Support Specialist',
      company: 'PromptReach Growth'
    });
  });

  it('skips boilerplate lines and reads the company from the line after the title', () => {
    const text = [
      'Posted 3 days ago',
      'Share this job',
      'Data Analyst',
      'Acme Corp',
      'Remote - United States',
      'We are looking for a Data Analyst to join the team and build reports.'
    ].join('\n');

    expect(inferJobMeta(text)).toEqual({
      title: 'Data Analyst',
      company: 'Acme Corp'
    });
  });

  it('does not treat a location line under the title as the company', () => {
    const text = [
      'Data Analyst',
      'Remote - United States',
      'Acme Corp',
      'Build reports for operations teams.'
    ].join('\n');

    expect(inferJobMeta(text)).toEqual({
      title: 'Data Analyst',
      company: 'Acme Corp'
    });
  });

  it('reads company and title from an is hiring sentence', () => {
    const text = 'Acme Corp is hiring a Senior Analyst to join our growing team. Apply today.';

    expect(inferJobMeta(text)).toEqual({
      title: 'Senior Analyst',
      company: 'Acme Corp'
    });
  });

  it('reads the title from a we are hiring sentence', () => {
    const text = "We're hiring a Support Specialist to answer customer chats.";

    expect(inferJobMeta(text)).toEqual({
      title: 'Support Specialist',
      company: 'Unknown company'
    });
  });

  it('strips markdown heading marks and reads an at company line', () => {
    const text = '# Product Designer\nat Bright Co\nDesign customer workflows.';

    expect(inferJobMeta(text)).toEqual({
      title: 'Product Designer',
      company: 'Bright Co'
    });
  });

  it('reads Role and Employer labels', () => {
    const text = 'Role: Support Specialist\nEmployer: PromptReach Growth\nHigh volume chat queues.';

    expect(inferJobMeta(text)).toEqual({
      title: 'Support Specialist',
      company: 'PromptReach Growth'
    });
  });

  it('keeps a clean first-line title when no labels exist', () => {
    const text = 'Senior Platform Engineer\nBuild internal platform services.';

    expect(inferJobMeta(text)).toEqual({
      title: 'Senior Platform Engineer',
      company: 'Unknown company'
    });
  });

  it('skips a long opening sentence and finds a later short title line', () => {
    const text = [
      'We are a fast growing company that believes in synergy and excellence every single day.',
      'Operations Manager',
      'Lead weekly planning and vendor follow ups.'
    ].join('\n');

    expect(inferJobMeta(text)).toEqual({
      title: 'Operations Manager',
      company: 'Unknown company'
    });
  });

  it('returns fallbacks for empty text', () => {
    expect(inferJobMeta('   \n\n  ')).toEqual({
      title: 'Pasted job ad',
      company: 'Unknown company'
    });
    expect(inferJobMeta('')).toEqual({
      title: 'Pasted job ad',
      company: 'Unknown company'
    });
  });
});

describe('formatEvaluationLabel', () => {
  it('formats title, company, and date', () => {
    const label = formatEvaluationLabel({
      jobTitle: 'Senior Data Engineer',
      company: 'Acme Corp',
      createdAt: '2026-12-04T15:30:00.000Z'
    });

    expect(label).toBe('Senior Data Engineer at Acme Corp - Dec 4, 2026');
  });

  it('uses fallbacks when title and company are missing', () => {
    expect(formatEvaluationLabel({})).toBe('Untitled role at Unknown company');
    expect(formatEvaluationLabel(null)).toBe('Untitled role at Unknown company');
  });

  it('omits the date when createdAt is missing or invalid', () => {
    expect(
      formatEvaluationLabel({ jobTitle: 'Data Analyst', company: 'Acme Corp', createdAt: 'not-a-date' })
    ).toBe('Data Analyst at Acme Corp');
  });

  it('does not repeat the company when the title already ends with it', () => {
    const label = formatEvaluationLabel({
      jobTitle: 'Senior Engineer at Acme',
      company: 'Acme',
      createdAt: '2026-01-02T00:00:00.000Z'
    });

    expect(label).toBe('Senior Engineer at Acme - Jan 2, 2026');
  });

  it('collapses whitespace in title and company', () => {
    const label = formatEvaluationLabel({
      jobTitle: '  Senior   Data\nEngineer ',
      company: ' Acme  Corp '
    });

    expect(label).toBe('Senior Data Engineer at Acme Corp');
  });

  it('truncates a very long title at a word boundary', () => {
    const label = formatEvaluationLabel({
      jobTitle: Array(20).fill('Word').join(' '),
      company: 'Acme'
    });

    expect(label).toBe(`${'Word '.repeat(15)}Word\u2026 at Acme`);
  });
});
