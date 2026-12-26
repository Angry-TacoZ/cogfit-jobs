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

  it('does not treat a tagline split as title and company', () => {
    const text = 'Join our team at Acme Corp\nSenior Data Engineer\nBuild pipelines.';

    expect(inferJobMeta(text)).toEqual({
      title: 'Senior Data Engineer',
      company: 'Unknown company'
    });
  });

  it('does not let a later prose split override the first-line title', () => {
    const text = 'Senior Data Engineer\nPartner with managers at Bright Co\nBuild pipelines.';

    expect(inferJobMeta(text)).toEqual({
      title: 'Senior Data Engineer',
      company: 'Unknown company'
    });
  });

  it('reads dash-separated label lines', () => {
    const text = 'Job Title - Senior Data Engineer\nCompany - Acme Corp\nBuild pipelines.';

    expect(inferJobMeta(text)).toEqual({
      title: 'Senior Data Engineer',
      company: 'Acme Corp'
    });
  });

  it('splits one-word titles and digit or lowercase company names', () => {
    expect(inferJobMeta('Barista at Blue Bottle Coffee\nServe drinks.')).toEqual({
      title: 'Barista',
      company: 'Blue Bottle Coffee'
    });
    expect(inferJobMeta('Senior Engineer at 3M\nBuild platforms.')).toEqual({
      title: 'Senior Engineer',
      company: '3M'
    });
    expect(inferJobMeta('Senior Engineer at atlassian\nBuild platforms.')).toEqual({
      title: 'Senior Engineer',
      company: 'atlassian'
    });
  });

  it('rejects employment types and locations as split companies', () => {
    expect(inferJobMeta('Data Analyst - Full-time\nBuild reports.')).toEqual({
      title: 'Data Analyst',
      company: 'Unknown company'
    });
    expect(inferJobMeta('Program Manager | Remote (US)\nRun programs.')).toEqual({
      title: 'Program Manager',
      company: 'Unknown company'
    });
  });

  it('rejects locations and employment types under the title as the company', () => {
    expect(inferJobMeta('Data Analyst\nRemote, United States\nAcme Corp\nBuild reports.')).toEqual({
      title: 'Data Analyst',
      company: 'Acme Corp'
    });
    expect(inferJobMeta('Data Analyst\nChicago, IL - Hybrid\nAcme Corp\nBuild reports.')).toEqual({
      title: 'Data Analyst',
      company: 'Acme Corp'
    });
    expect(inferJobMeta('Data Analyst\nFull-time\nAcme Corp\nBuild reports.')).toEqual({
      title: 'Data Analyst',
      company: 'Acme Corp'
    });
  });

  it('ignores generic hiring subjects as the company', () => {
    expect(inferJobMeta('Our growing team is hiring a Data Analyst to build reports.')).toEqual({
      title: 'Data Analyst',
      company: 'Unknown company'
    });
  });

  it('cuts hiring titles at sentence boundaries and strips retained articles', () => {
    expect(inferJobMeta('Acme Corp is hiring a Senior Analyst. Join our growing team today.')).toEqual({
      title: 'Senior Analyst',
      company: 'Acme Corp'
    });
    expect(inferJobMeta("We're hiring for a Support Specialist to answer chats.")).toEqual({
      title: 'Support Specialist',
      company: 'Unknown company'
    });
  });

  it('keeps titles that contain the word to', () => {
    expect(inferJobMeta("We're hiring a Return to Work Coordinator to help clients.")).toEqual({
      title: 'Return to Work Coordinator',
      company: 'Unknown company'
    });
  });

  it('strips a salary annotation from a title line', () => {
    expect(inferJobMeta('Senior Engineer ($120,000 per year)\nAcme Corp\nBuild platforms.')).toEqual({
      title: 'Senior Engineer',
      company: 'Acme Corp'
    });
  });

  it('reads a title after a Job Description label', () => {
    expect(inferJobMeta('Job Description: Senior Data Engineer\nAcme Corp\nBuild pipelines.')).toEqual({
      title: 'Senior Data Engineer',
      company: 'Acme Corp'
    });
  });

  it('stops labeled-value search at similar-jobs sections', () => {
    const text = [
      'Data Analyst',
      'Acme Corp',
      'Build reports for teams.',
      'Similar jobs',
      'Title: Principal Engineer',
      'Company: OtherCo'
    ].join('\n');

    expect(inferJobMeta(text)).toEqual({
      title: 'Data Analyst',
      company: 'Acme Corp'
    });
  });

  it('rejects a location written as the labeled company', () => {
    expect(inferJobMeta('Title: Data Analyst\nCompany: Remote\nBuild reports.')).toEqual({
      title: 'Data Analyst',
      company: 'Unknown company'
    });
  });

  it('reads Position Title and Employer Name labels', () => {
    expect(inferJobMeta('Position Title: Senior Data Engineer\nEmployer Name: Acme Corp\nBuild pipelines.')).toEqual({
      title: 'Senior Data Engineer',
      company: 'Acme Corp'
    });
  });

  it('does not take an About the job sentence as the title', () => {
    const text = [
      'About the job at Railbookers, we believe that the best audits start with curiosity.',
      'Railbookers is hiring an Internal Auditor to test controls.'
    ].join('\n');

    expect(inferJobMeta(text)).toEqual({
      title: 'Internal Auditor',
      company: 'Railbookers'
    });
  });

  it('reads the company from an About company header', () => {
    const text = 'About Quantiphi\nCareers\nStaff Internal Auditor\nAudit financial records and controls.';

    expect(inferJobMeta(text)).toEqual({
      title: 'Staff Internal Auditor',
      company: 'Quantiphi'
    });
  });

  it('reads a company printed before the title', () => {
    const text = 'Job details:\nQuantiphi\nStaff Internal Auditor\nAudit financial records and controls.';

    expect(inferJobMeta(text)).toEqual({
      title: 'Staff Internal Auditor',
      company: 'Quantiphi'
    });
  });

  it('does not swap a company header and a plain title', () => {
    expect(inferJobMeta('Quantiphi\nInternal Auditor\nAudit records.')).toEqual({
      title: 'Internal Auditor',
      company: 'Quantiphi'
    });
  });

  it('does not take About us or a tagline before the title as the company', () => {
    expect(inferJobMeta('About us\nStaff Internal Auditor\nAudit records.')).toEqual({
      title: 'Staff Internal Auditor',
      company: 'Unknown company'
    });
    expect(inferJobMeta('Build Something Great\nStaff Internal Auditor\nAudit records.')).toEqual({
      title: 'Staff Internal Auditor',
      company: 'Unknown company'
    });
  });

  it('skips a Company label line when finding the company after the title', () => {
    const text = 'Job Title\nStaff Internal Auditor\nCompany\nQuantiphi\nAudit records.';

    expect(inferJobMeta(text)).toEqual({
      title: 'Staff Internal Auditor',
      company: 'Quantiphi'
    });
  });

  it('reads a title after a Job Details label on the same line', () => {
    expect(inferJobMeta('Job Details: Staff Internal Auditor\nQuantiphi\nAudit records.')).toEqual({
      title: 'Staff Internal Auditor',
      company: 'Quantiphi'
    });
  });

  it('accepts digit-containing company names', () => {
    expect(inferJobMeta('Internal Auditor\nMembers 1st\nAudit records.')).toEqual({
      title: 'Internal Auditor',
      company: 'Members 1st'
    });
  });

  it('reads the company named inside an About the job opener', () => {
    const text = [
      'About the job at Railbookers, we believe that the best audits start with curiosity.',
      'Internal Auditor',
      'Audit records.'
    ].join('\n');

    expect(inferJobMeta(text)).toEqual({
      title: 'Internal Auditor',
      company: 'Railbookers'
    });
  });

  it('finds a title after many header lines', () => {
    const text = [
      'Job details',
      'Share this job',
      'Posted 2 days ago',
      'Remote - United States',
      'Full-time',
      'Apply now',
      'Search jobs',
      'Careers',
      'Home',
      'Menu',
      'Filter',
      'Staff Internal Auditor',
      'Quantiphi',
      'Audit records.'
    ].join('\n');

    expect(inferJobMeta(text)).toEqual({
      title: 'Staff Internal Auditor',
      company: 'Quantiphi'
    });
  });

  it('does not let a lowercase keyword prose line steal a plain title on a tie', () => {
    const text = 'Gardener\nAcme Corp\ndrive sales growth for the branch team daily';

    expect(inferJobMeta(text)).toEqual({
      title: 'Gardener',
      company: 'Acme Corp'
    });
  });

  it('does not let a late keyword bullet override an early title', () => {
    const text = [
      'Teller',
      'Acme Corp',
      'Job details',
      'Share this job',
      'Posted 2 days ago',
      'Remote - United States',
      'Apply now',
      'Search jobs',
      'Careers',
      'Home',
      'Menu',
      'Filter',
      'Full-time',
      'Grow your career - Brightpath',
      'Experience with data pipelines and SQL dashboards for everyone'
    ].join('\n');

    expect(inferJobMeta(text)).toEqual({
      title: 'Teller',
      company: 'Acme Corp'
    });
  });

  it('does not read a place opener as the company', () => {
    const text = 'Austin Texas is home to great audits.\nInternal Auditor\nAudit records.';

    expect(inferJobMeta(text)).toEqual({
      title: 'Internal Auditor',
      company: 'Unknown company'
    });
  });

  it('prefers a short non-keyword title over a keyword-rich bullet', () => {
    const text = [
      'UX Researcher',
      'Acme Corp',
      "What you'll do",
      'Experience with data pipelines and SQL dashboards'
    ].join('\n');

    expect(inferJobMeta(text)).toEqual({
      title: 'UX Researcher',
      company: 'Acme Corp'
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

  it('does not repeat the company after a hyphen', () => {
    const label = formatEvaluationLabel({
      jobTitle: 'Senior Engineer - Acme',
      company: 'Acme',
      createdAt: '2026-01-02T00:00:00.000Z'
    });

    expect(label).toBe('Senior Engineer at Acme - Jan 2, 2026');
  });

  it('truncates a very long company in the label', () => {
    const label = formatEvaluationLabel({
      jobTitle: 'Engineer',
      company: Array(10).fill('Word').join(' ')
    });

    expect(label).toBe(`Engineer at ${'Word '.repeat(7)}Word\u2026`);
  });

  it('truncates a very long title at a word boundary', () => {
    const label = formatEvaluationLabel({
      jobTitle: Array(20).fill('Word').join(' '),
      company: 'Acme'
    });

    expect(label).toBe(`${'Word '.repeat(15)}Word\u2026 at Acme`);
  });
});
