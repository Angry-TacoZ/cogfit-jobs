import Button from '../components/Button';
import MatchedJobs from '../components/MatchedJobs';

export default function MatchesPage({ go, profile }) {
  const generateReportForJob = (suggestion) => {
    sessionStorage.setItem('cogfit.pendingJob', JSON.stringify({
      title: String(suggestion?.title || '').slice(0, 160),
      company: String(suggestion?.companyName || '').slice(0, 160),
      description: String(suggestion?.description || ''),
      notes: ''
    }));
    go('evaluator');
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
      {profile ? (
        <MatchedJobs profile={profile} onSelectJob={generateReportForJob} />
      ) : (
        <section className="form-panel">
          <p className="hint-text">
            Build or load a work-fit profile first. Matching uses your workstyle signals, so there is nothing to match against yet.
          </p>
          <Button onClick={() => go('profile')}>Build profile first</Button>
        </section>
      )}
    </div>
  );
}
