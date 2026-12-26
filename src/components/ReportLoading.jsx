import CogMotionMark from './CogMotionMark';

export default function ReportLoading() {
  return (
    <div className="report-loading-overlay" role="status" aria-live="polite">
      <div className="report-loading-card">
        <CogMotionMark className="report-loading-cog" />
        <h2>Processing</h2>
        <p>Gemini is comparing this job against your work-fit profile. This can take up to a minute.</p>
      </div>
    </div>
  );
}
