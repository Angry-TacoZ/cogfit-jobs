import { useRef, useState } from 'react';
import AuthPanel from '../components/AuthPanel';
import Button from '../components/Button';
import MatchedJobs from '../components/MatchedJobs';
import ReportLoading from '../components/ReportLoading';
import { runJobEvaluation } from '../lib/runEvaluation';

export default function MatchesPage({ go, profile }) {
  const [generating, setGenerating] = useState(false);
  const [reportError, setReportError] = useState('');
  const generatingRef = useRef(false);

  const generateReportForJob = async (suggestion) => {
    if (generatingRef.current) return;
    generatingRef.current = true;
    const notesParts = [];
    if (suggestion?.descriptionTruncated) {
      notesParts.push('Description truncated to the first 12,000 characters for this report.');
    }
    if ((suggestion?.title || '').length > 160 || (suggestion?.companyName || '').length > 160) {
      notesParts.push('Job title and company were shortened to 160 characters for this report.');
    }
    setReportError('');
    setGenerating(true);
    try {
      await runJobEvaluation({
        title: String(suggestion?.title || ''),
        company: String(suggestion?.companyName || ''),
        description: String(suggestion?.description || ''),
        notes: notesParts.join(' ')
      });
      generatingRef.current = false;
      go('results');
    } catch (error) {
      setReportError(error?.message || 'The report could not be generated. Your matches are still here.');
      generatingRef.current = false;
      setGenerating(false);
    }
  };

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <h1>Jobs that match your workstyle</h1>
          <p>Ashby jobs suggested from your profile workstyle signals, not a fit score. Generate a report to confirm fit.</p>
        </div>
        {!profile && <Button onClick={() => go('profile')}>Build profile first</Button>}
      </div>
      <AuthPanel compact />
      {reportError && <div className="error" role="alert">{reportError}</div>}
      {profile ? (
        <MatchedJobs profile={profile} onSelectJob={generateReportForJob} reportBusy={generating} />
      ) : (
        <section className="form-panel">
          <p className="hint-text">
            Build or load a work-fit profile first. Matching uses your workstyle signals, so there is nothing to match against yet.
          </p>
          <Button onClick={() => go('profile')}>Build profile first</Button>
        </section>
      )}
      {generating && <ReportLoading />}
    </div>
  );
}
