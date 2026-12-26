import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./llmAdapter', () => ({
  llmAdapter: { evaluateJob: vi.fn() }
}));

vi.mock('./firebaseClient', () => ({
  saveCloudEvaluation: vi.fn()
}));

vi.mock('./storage', () => ({
  loadGeneratedProfile: vi.fn(),
  loadProfileAnswers: vi.fn(),
  loadResumeEvidence: vi.fn(),
  saveEvaluation: vi.fn()
}));

const { llmAdapter } = await import('./llmAdapter');
const { saveCloudEvaluation } = await import('./firebaseClient');
const { loadGeneratedProfile, loadProfileAnswers, loadResumeEvidence, saveEvaluation } = await import('./storage');
const { runJobEvaluation } = await import('./runEvaluation');

const profile = { profile_id: 'profile_1', confidence_score: 80 };
const answers = { q1: 'Build useful systems.' };
const resumeEvidence = { sourceType: 'resume', evidence: [] };
const evaluation = { id: 'eval-1', jobTitle: 'Role', company: 'Acme' };
const savedEvaluation = { ...evaluation, profile_id: 'profile_1' };

beforeEach(() => {
  vi.clearAllMocks();
  loadGeneratedProfile.mockReturnValue(profile);
  loadProfileAnswers.mockReturnValue(answers);
  loadResumeEvidence.mockReturnValue(resumeEvidence);
  llmAdapter.evaluateJob.mockResolvedValue(evaluation);
  saveCloudEvaluation.mockResolvedValue(savedEvaluation);
});

describe('runJobEvaluation', () => {
  it('rejects when no profile is loaded and never calls the model', async () => {
    loadGeneratedProfile.mockReturnValue(null);

    await expect(runJobEvaluation({ title: 'Role', company: 'Acme', description: 'x'.repeat(150), notes: '' }))
      .rejects.toThrow('Build or load a work-fit profile before evaluating a job ad.');
    expect(llmAdapter.evaluateJob).not.toHaveBeenCalled();
  });

  it('builds the evaluator evidence shape and saves locally then to the cloud', async () => {
    const result = await runJobEvaluation({
      title: ` ${'T'.repeat(200)} `,
      company: ' Acme Corp ',
      description: 'Systems role with ownership and asynchronous written updates across workflow automation.',
      notes: 'note'
    });

    expect(result).toBe(evaluation);
    expect(llmAdapter.evaluateJob).toHaveBeenCalledWith(
      { resumeEvidence, questionnaireEvidence: { profile, answers } },
      expect.objectContaining({
        title: 'T'.repeat(160),
        company: 'Acme Corp',
        notes: 'note'
      })
    );
    expect(saveEvaluation).toHaveBeenCalledTimes(2);
    expect(saveEvaluation).toHaveBeenNthCalledWith(1, evaluation);
    expect(saveEvaluation).toHaveBeenNthCalledWith(2, savedEvaluation);
    expect(saveCloudEvaluation).toHaveBeenCalledWith(
      { resumeEvidence, questionnaireEvidence: { profile, answers } },
      evaluation,
      expect.objectContaining({ title: 'T'.repeat(160), company: 'Acme Corp' })
    );
  });

  it('keeps the local report when the cloud save fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    saveCloudEvaluation.mockRejectedValue(new Error('cloud unavailable'));

    const result = await runJobEvaluation({
      title: 'Role',
      company: 'Acme',
      description: 'Systems role with ownership and asynchronous written updates across workflow automation.',
      notes: ''
    });

    expect(result).toBe(evaluation);
    expect(saveEvaluation).toHaveBeenCalledTimes(1);
    expect(saveEvaluation).toHaveBeenCalledWith(evaluation);
    warn.mockRestore();
  });

  it('falls back on blank title and company', async () => {
    await runJobEvaluation({ title: '  ', company: '', description: 'x'.repeat(150), notes: '' });

    expect(llmAdapter.evaluateJob).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ title: 'Pasted job ad', company: 'Unknown company' })
    );
  });
});
