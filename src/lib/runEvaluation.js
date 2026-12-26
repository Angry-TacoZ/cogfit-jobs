import { saveCloudEvaluation } from './firebaseClient';
import { llmAdapter } from './llmAdapter';
import {
  loadGeneratedProfile,
  loadProfileAnswers,
  loadResumeEvidence,
  saveEvaluation
} from './storage';

// Runs one live job evaluation from stored profile evidence. This is the
// shared core of the evaluator page flow: build evidence the same way,
// fall back on blank title/company, save locally first, then try the cloud
// copy without losing the report when the cloud save fails.
export async function runJobEvaluation(job) {
  const profile = loadGeneratedProfile();
  if (!profile) {
    throw new Error('Build or load a work-fit profile before evaluating a job ad.');
  }
  if (!String(job?.description || '').trim()) {
    throw new Error('Paste a job ad before generating a report.');
  }

  const evidence = {
    resumeEvidence: loadResumeEvidence(),
    questionnaireEvidence: { profile, answers: loadProfileAnswers() }
  };
  const jobToEvaluate = {
    ...job,
    title: String(job.title || '').trim().slice(0, 160) || 'Pasted job ad',
    company: String(job.company || '').trim().slice(0, 160) || 'Unknown company'
  };

  const evaluation = await llmAdapter.evaluateJob(evidence, jobToEvaluate);
  saveEvaluation(evaluation);
  try {
    const savedEvaluation = await saveCloudEvaluation(evidence, evaluation, jobToEvaluate);
    saveEvaluation(savedEvaluation);
  } catch (cloudSaveError) {
    console.warn('Cloud evaluation save failed after live evaluation succeeded', cloudSaveError);
  }
  return evaluation;
}
