import { useState } from 'react';
import Button from '../components/Button';
import AuthPanel from '../components/AuthPanel';
import MatchedJobs from '../components/MatchedJobs';
import { sampleJobs } from '../data/sampleJobs';
import { sampleEvaluations } from '../data/sampleEvaluations';
import { llmAdapter } from '../lib/llmAdapter';
import {
  loadGeneratedProfile,
  loadProfileAnswers,
  loadResumeEvidence,
  saveEvaluation
} from '../lib/storage';
import { saveCloudEvaluation } from '../lib/firebaseClient';
import { inferJobMeta } from '../lib/jobMeta';

const emptyJob = { title: '', company: '', description: '', notes: '' };

function combinedJobText(job) {
  return [
    job.title,
    job.company,
    job.description,
    job.notes && `Interest notes: ${job.notes}`
  ].filter(Boolean).join('\n\n');
}

export default function JobEvaluator({ go }) {
  const [metaEdited, setMetaEdited] = useState(() => {
    try {
      const pending = JSON.parse(sessionStorage.getItem('cogfit.pendingJob') || 'null');
      return {
        title: Boolean(pending?.title),
        company: Boolean(pending?.company)
      };
    } catch {
      return { title: false, company: false };
    }
  });
  const [job, setJob] = useState(() => {
    const pending = sessionStorage.getItem('cogfit.pendingJob');
    if (!pending) return emptyJob;
    sessionStorage.removeItem('cogfit.pendingJob');
    try {
      const sample = JSON.parse(pending);
      return {
        title: sample.title || '',
        company: sample.company || '',
        description: sample.description || '',
        notes: sample.notes || ''
      };
    } catch {
      return emptyJob;
    }
  });
  const [sampleId, setSampleId] = useState(() => {
    const pending = sessionStorage.getItem('cogfit.pendingSampleId');
    if (!pending) return '';
    sessionStorage.removeItem('cogfit.pendingSampleId');
    return pending;
  });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [metaNotice, setMetaNotice] = useState('');
  const profile = loadGeneratedProfile();
  const answers = loadProfileAnswers();
  const resumeEvidence = loadResumeEvidence();

  const leaveSampleMode = () => {
    if (sampleId) {
      setMetaNotice('Sample mode is off. This will run as a custom ad with a live evaluation.');
    }
    setSampleId('');
  };

  const updatePastedAd = (value) => {
    const flags = value.trim() ? metaEdited : { title: false, company: false };
    if (!value.trim()) setMetaEdited(flags);
    const meta = inferJobMeta(value);
    setJob((current) => ({
      title: flags.title ? current.title : meta.title,
      company: flags.company ? current.company : meta.company,
      description: value,
      notes: ''
    }));
    leaveSampleMode();
  };

  const updateMetaField = (field, value) => {
    setMetaEdited((current) => ({ ...current, [field]: true }));
    setJob((current) => ({ ...current, [field]: value }));
    leaveSampleMode();
  };

  const resetMetaFromText = () => {
    const meta = inferJobMeta(job.description);
    setMetaEdited({ title: false, company: false });
    setJob((current) => ({ ...current, title: meta.title, company: meta.company }));
    leaveSampleMode();
  };

  const selectMatchedJob = (suggestion) => {
    if (sampleId) {
      setMetaNotice('Sample mode is off. This will run as a custom ad with a live evaluation.');
    }
    setSampleId('');
    setError('');
    setMetaEdited({ title: true, company: true });
    setJob({
      title: String(suggestion?.title || '').slice(0, 160),
      company: String(suggestion?.companyName || '').slice(0, 160),
      description: String(suggestion?.description || ''),
      notes: ''
    });
  };

  const loadSample = (sample) => {
    setSampleId(sample.id);
    setMetaNotice('');
    setMetaEdited({
      title: Boolean(sample.title),
      company: Boolean(sample.company)
    });
    setJob({
      title: sample.title,
      company: sample.company,
      description: combinedJobText(sample),
      notes: ''
    });
  };

  const evaluate = async () => {
    setError('');
    if (!profile) {
      setError('Build or load a work-fit profile before evaluating a job ad.');
      return;
    }
    if (!job.description.trim()) {
      setError('Paste a job ad before generating a report.');
      return;
    }
    if (sampleId && sampleEvaluations[sampleId]) {
      saveEvaluation({
        ...sampleEvaluations[sampleId],
        createdAt: new Date().toISOString(),
        id: `${sampleEvaluations[sampleId].id}-${Date.now()}`
      });
      go('results');
      return;
    }
    if (!profile) {
      setError('Build or load a work-fit profile before evaluating a job ad.');
      return;
    }
    setLoading(true);
    try {
      const evidence = {
        resumeEvidence,
        questionnaireEvidence: { profile, answers }
      };
      const jobToEvaluate = {
        ...job,
        title: job.title.trim().slice(0, 160) || 'Pasted job ad',
        company: job.company.trim().slice(0, 160) || 'Unknown company'
      };
      const evaluation = await llmAdapter.evaluateJob(evidence, jobToEvaluate);
      saveEvaluation(evaluation);
      try {
        const savedEvaluation = await saveCloudEvaluation(evidence, evaluation, jobToEvaluate);
        saveEvaluation(savedEvaluation);
      } catch (cloudSaveError) {
        console.warn('Cloud evaluation save failed after live evaluation succeeded', cloudSaveError);
      }
      go('results');
    } catch (evaluationError) {
      setError(evaluationError?.message || 'The evaluator failed. Your profile and job text are still saved locally if you entered them.');
    } finally {
      setLoading(false);
    }
  };

  const metaIsManual = metaEdited.title || metaEdited.company;

  return (
    <div className="page">
      <div className="page-heading">
        <div>
          <h1>Evaluate a job ad</h1>
          <p>Paste a role and get a live model analysis with separate scores for fit, callback likelihood, cognitive load, and workstyle risk.</p>
        </div>
        {!profile && <Button onClick={() => go('profile')}>Build profile first</Button>}
      </div>
      <AuthPanel compact />
      <div className="sample-row">
        {sampleJobs.map((sample) => (
          <Button key={sample.id} variant="secondary" onClick={() => loadSample(sample)}>{sample.label}: {sample.title}</Button>
        ))}
      </div>
      {sampleId && <div className="success" role="status">Sample report ready. Click Generate scored report to view it without signing in.</div>}
      {!sampleId && metaNotice && <div className="success" role="status">{metaNotice}</div>}
      {error && <div className="error">{error}</div>}
      {profile && <MatchedJobs profile={profile} onSelectJob={selectMatchedJob} />}
      <section className="form-panel">
        <div className="two-col wide">
          <label className="field">
            <span>Job title</span>
            <input
              type="text"
              maxLength={160}
              aria-describedby="job-meta-hint"
              value={job.title}
              onChange={(event) => updateMetaField('title', event.target.value)}
              placeholder="Example: Senior Data Engineer"
            />
          </label>
          <label className="field">
            <span>Company</span>
            <input
              type="text"
              maxLength={160}
              aria-describedby="job-meta-hint"
              value={job.company}
              onChange={(event) => updateMetaField('company', event.target.value)}
              placeholder="Example: Acme Corp"
            />
          </label>
        </div>
        <p className="hint-text wide" id="job-meta-hint">
          {metaIsManual
            ? 'Title and company were set by you or by a sample. They will not auto-update while you type. Use the reset button to guess again from the pasted text. Empty fields fall back to Pasted job ad and Unknown company.'
            : 'Title and company are guessed from the pasted text below. Fix them here if the guess is wrong. They are saved with the report and shown in Past evaluations.'}
        </p>
        {metaIsManual && (
          <div className="wide">
            <Button variant="secondary" onClick={resetMetaFromText}>Reset title and company from pasted text</Button>
          </div>
        )}
        <label className="field wide">
          <span>Paste the full job ad</span>
          <textarea
            rows={18}
            aria-describedby="job-meta-hint"
            value={job.description}
            onChange={(event) => updatePastedAd(event.target.value)}
            placeholder="Paste the title, company, responsibilities, requirements, compensation, location, and any notes about why you are interested."
          />
        </label>
        <div className="wide">
          <Button onClick={evaluate} disabled={loading}>{loading ? 'Evaluating...' : 'Generate scored report'}</Button>
        </div>
      </section>
    </div>
  );
}
