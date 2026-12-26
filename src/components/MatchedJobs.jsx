import { useState } from 'react';
import Button from './Button';
import { callFindMatchingJobs } from '../lib/firebaseClient';

function formatDate(value) {
  if (!value) return '';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC'
  });
}

export default function MatchedJobs({ profile, onSelectJob, reportBusy = false }) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  const findJobs = async () => {
    setError('');
    setLoading(true);
    try {
      const data = await callFindMatchingJobs(profile);
      setResult(data);
    } catch (findError) {
      setResult(null);
      setError(findError?.message || 'Matching jobs could not be loaded. Try again in a few minutes.');
    } finally {
      setLoading(false);
    }
  };

  const suggestions = result?.suggestions || [];
  const boardErrors = result?.errors || [];

  return (
    <section className="form-panel matched-jobs" aria-label="Matching Ashby jobs">
      <h2>Suggested Ashby jobs</h2>
      <p className="hint-text">
        Suggested from your profile workstyle signals, not a fit score. Pick a job below and generate a report to confirm fit.
      </p>
      <div>
        <Button onClick={findJobs} disabled={loading}>
          {loading ? 'Finding matching jobs...' : 'Find jobs that match my profile'}
        </Button>
      </div>
      {error && <div className="error" role="alert">{error}</div>}
      {result && boardErrors.length > 0 && (
        <div
          className={suggestions.length > 0 ? 'success' : 'error'}
          role={suggestions.length > 0 ? 'status' : 'alert'}
        >
          Some job boards could not be loaded. Showing matches from the boards that responded.
        </div>
      )}
      {result && Array.isArray(result.warnings) && result.warnings.length > 0 && (
        <p className="hint-text">{result.warnings.join(' ')}</p>
      )}
      {result && suggestions.length === 0 && !error && (
        <p className="hint-text matched-jobs-empty">
          No Ashby jobs matched your workstyle signals this time. Try again later, or paste a job ad below.
        </p>
      )}
      {suggestions.length > 0 && (
        <div className="matched-jobs-grid">
          {suggestions.map((suggestion) => {
            const metaParts = [
              suggestion.location,
              suggestion.employmentType,
              suggestion.department,
              formatDate(suggestion.datePosted),
              suggestion.descriptionTruncated ? 'Description shortened for the report' : null
            ].filter(Boolean);
            return (
              <article className="matched-job-card" key={`${suggestion.sourceUrl || suggestion.title}-${suggestion.title}`}>
                <h3>{suggestion.title}</h3>
                <p className="matched-job-company">{suggestion.companyName}</p>
                {metaParts.length > 0 && <p className="matched-job-meta">{metaParts.join(' · ')}</p>}
                {Array.isArray(suggestion.reasons) && suggestion.reasons.length > 0 && (
                  <>
                    <p className="matched-job-label">Why this was suggested</p>
                    <ul>
                      {suggestion.reasons.map((reason, index) => <li key={`${reason}-${index}`}>{reason}</li>)}
                    </ul>
                  </>
                )}
                {Array.isArray(suggestion.cautions) && suggestion.cautions.length > 0 && (
                  <>
                    <p className="matched-job-label">Watch out</p>
                    <ul className="matched-job-cautions">
                      {suggestion.cautions.map((caution, index) => <li key={`${caution}-${index}`}>{caution}</li>)}
                    </ul>
                  </>
                )}
                <div className="matched-job-actions">
                  <Button variant="secondary" disabled={reportBusy} onClick={() => onSelectJob(suggestion)}>
                    {reportBusy ? 'Generating...' : 'Generate report for this job'}
                  </Button>
                  {suggestion.sourceUrl && (
                    <a href={suggestion.sourceUrl} target="_blank" rel="noreferrer">View on Ashby</a>
                  )}
                  {suggestion.applyUrl && suggestion.applyUrl !== suggestion.sourceUrl && (
                    <a href={suggestion.applyUrl} target="_blank" rel="noreferrer">Apply</a>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {result && Array.isArray(result.assumptions) && result.assumptions.length > 0 && (
        <p className="hint-text">{result.assumptions.join(' ')}</p>
      )}
    </section>
  );
}
