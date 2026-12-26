import { initializeApp, getApps } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import {
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from 'firebase/auth';
import { getFunctions, httpsCallable } from 'firebase/functions';

let app;
let appPromise;
let appCheckStarted = false;

async function loadFirebaseConfig() {
  if (window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
    const response = await fetch('/__/firebase/init.json');
    if (!response.ok) {
      throw new Error('Firebase Hosting init config is unavailable.');
    }
    return response.json();
  }

  const config = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID
  };
  const missing = Object.entries(config)
    .filter(([, value]) => !value)
    .map(([key]) => key);

  if (missing.length) {
    throw new Error(`Local Firebase config is missing: ${missing.join(', ')}. Production uses Firebase Hosting init config.`);
  }

  return config;
}

export async function getFirebaseApp() {
  if (!appPromise) {
    appPromise = loadFirebaseConfig().then((config) => {
      app = getApps()[0] || initializeApp(config);
      return app;
    });
  }
  return appPromise;
}

export async function startAppCheck() {
  const siteKey = import.meta.env.VITE_FIREBASE_APPCHECK_SITE_KEY?.trim();
  if (!siteKey) {
    throw new Error('Firebase App Check site key is missing.');
  }
  if (!appCheckStarted) {
    initializeAppCheck(await getFirebaseApp(), {
      provider: new ReCaptchaEnterpriseProvider(siteKey),
      isTokenAutoRefreshEnabled: true
    });
    appCheckStarted = true;
  }
}

export async function getFirebaseAuth() {
  return getAuth(await getFirebaseApp());
}

async function requireCurrentUser(action) {
  const auth = await getFirebaseAuth();
  if (!auth.currentUser) {
    throw new Error(`Sign in before ${action}.`);
  }
  return auth.currentUser;
}

export function protectedApiError(error, action = 'protected action') {
  const code = String(error?.code || '').replace(/^functions\//, '');
  const message = error?.message || '';
  if (message.includes('appCheck') || message.includes('AppCheck') || message.includes('403')) {
    return new Error('The protected live evaluator rejected this request. Try again from a normal browser window. If it still fails, contact James so the App Check domain settings can be verified.');
  }

  if (code === 'unauthenticated') {
    return new Error('Sign in again before using live scoring. Your session may have expired.');
  }
  if (code === 'permission-denied') {
    return new Error('This account is not allowed to use that protected action.');
  }
  if (code === 'resource-exhausted') {
    return new Error(message || 'The live scoring quota has been reached. Try again later.');
  }
  if (code === 'invalid-argument') {
    return new Error(message || 'The evaluator rejected the input. Check for missing or unusually long answers.');
  }
  if (code === 'failed-precondition') {
    return new Error(message || 'The live evaluator is not fully configured yet.');
  }
  if (code === 'deadline-exceeded') {
    return new Error('The live evaluator timed out before finishing. Try a shorter job ad or try again.');
  }
  if (code === 'unavailable') {
    return new Error('The live evaluator is temporarily unavailable. Try again in a few minutes.');
  }
  if (code === 'internal' || message === 'internal') {
    return new Error(`The ${action} hit a server error. Try again once. If it repeats, contact James with what step failed.`);
  }

  return new Error(message || 'The protected live evaluator failed. Try again, or contact James if it repeats.');
}

async function runProtectedCall(action, callback) {
  try {
    return await callback();
  } catch (error) {
    throw protectedApiError(error, action);
  }
}

export async function watchAuth(callback) {
  return onAuthStateChanged(await getFirebaseAuth(), callback);
}

export async function signInWithEmail(email, password) {
  return signInWithEmailAndPassword(await getFirebaseAuth(), email, password);
}

export async function createAccountWithEmail(email, password) {
  return createUserWithEmailAndPassword(await getFirebaseAuth(), email, password);
}

export async function signOutCurrentUser() {
  return signOut(await getFirebaseAuth());
}

export async function callEvaluateJob(evidence, jobAd) {
  return runProtectedCall('live evaluation', async () => {
    await startAppCheck();
    await requireCurrentUser('running live analysis');
    const functions = getFunctions(await getFirebaseApp(), 'us-central1');
    const evaluateJob = httpsCallable(functions, 'evaluateJob');
    const response = await evaluateJob({ evidence, jobAd });
    return response.data;
  });
}

export async function callGenerateProfile(answers, draftProfile, resumeEvidence = null) {
  return runProtectedCall('live profile generation', async () => {
    await startAppCheck();
    await requireCurrentUser('generating the final work-fit profile');
    const functions = getFunctions(await getFirebaseApp(), 'us-central1');
    const generateProfile = httpsCallable(functions, 'generateProfile');
    const response = await generateProfile({ answers, draftProfile, resumeEvidence });
    return response.data;
  });
}

export async function callFindMatchingJobs(profile) {
  return runProtectedCall('Ashby job matching', async () => {
    await startAppCheck();
    await requireCurrentUser('finding matching jobs');
    const functions = getFunctions(await getFirebaseApp(), 'us-central1');
    const findMatchingJobs = httpsCallable(functions, 'findMatchingJobs');
    const response = await findMatchingJobs({ profile });
    return {
      suggestions: Array.isArray(response.data?.suggestions) ? response.data.suggestions : [],
      errors: Array.isArray(response.data?.errors) ? response.data.errors : [],
      warnings: Array.isArray(response.data?.warnings) ? response.data.warnings : [],
      assumptions: Array.isArray(response.data?.assumptions) ? response.data.assumptions : []
    };
  });
}

export async function saveCloudProfile(profile, answers = {}, resumeEvidence = null) {
  return runProtectedCall('cloud profile save', async () => {
    await startAppCheck();
    await requireCurrentUser('saving your profile');
    const functions = getFunctions(await getFirebaseApp(), 'us-central1');
    const saveProfile = httpsCallable(functions, 'saveProfile');
    const response = await saveProfile({ profile, answers, resumeEvidence });
    return response.data;
  });
}

export async function saveCloudEvaluation(evidence, evaluation, jobAd) {
  return runProtectedCall('cloud evaluation save', async () => {
    await startAppCheck();
    await requireCurrentUser('saving the job evaluation');
    const functions = getFunctions(await getFirebaseApp(), 'us-central1');
    const saveEvaluation = httpsCallable(functions, 'saveEvaluation');
    const response = await saveEvaluation({ evidence, evaluation, jobAd });
    return response.data;
  });
}

export async function loadCloudEvaluations() {
  return runProtectedCall('saved evaluation load', async () => {
    await startAppCheck();
    await requireCurrentUser('loading saved evaluations');
    const functions = getFunctions(await getFirebaseApp(), 'us-central1');
    const getUserEvaluations = httpsCallable(functions, 'getUserEvaluations');
    const response = await getUserEvaluations({});
    return Array.isArray(response.data?.evaluations) ? response.data.evaluations : [];
  });
}

export async function saveCloudFeedback(profileId, evaluationId, value) {
  return runProtectedCall('feedback save', async () => {
    await startAppCheck();
    await requireCurrentUser('saving feedback');
    const functions = getFunctions(await getFirebaseApp(), 'us-central1');
    const saveFeedback = httpsCallable(functions, 'saveFeedback');
    await saveFeedback({ profileId, evaluationId, value });
  });
}

export async function loadAdminFeedbackSummary() {
  return runProtectedCall('admin dashboard load', async () => {
    await startAppCheck();
    await requireCurrentUser('opening the admin dashboard');
    const functions = getFunctions(await getFirebaseApp(), 'us-central1');
    const getAdminFeedbackSummary = httpsCallable(functions, 'getAdminFeedbackSummary');
    const response = await getAdminFeedbackSummary({});
    return response.data;
  });
}
