# CogFit Jobs

**[Open the live demo](https://cogfit-jobs.web.app/)**

CogFit Jobs is a public-facing React and Vite prototype for profile-based job-fit analysis. It helps nontraditional candidates compare a job ad against work style, evidence, constraints, cognitive fit, and likely day-to-day role demands.

Live profile generation and job evaluation run through Firebase callable Cloud Functions. The browser never receives the Gemini API key. Profile answers, generated profiles, evaluations, and feedback are cached in `localStorage` and saved to Firestore under the signed-in user's account.

## Live demo & access modes

- **Signed-out sample workflow:** Visitors can inspect the interactive job-fit workflow and scored sample report at [`https://cogfit-jobs.web.app/`](https://cogfit-jobs.web.app/) without signing in or invoking paid model APIs. Sample reports are scored locally from built-in sample data and are labelled as samples.
- **Authenticated live evaluation:** Signed-in non-anonymous users with valid Firebase App Check tokens (reCAPTCHA Enterprise) invoke server-side Gemini callable Functions bounded by source-default daily quotas (`5` calls/user, `50` global).
- **Authenticated job matching:** Signed-in users can open Matches, which pulls configured public Ashby boards server-side and ranks them with deterministic workstyle rules. Matching never calls the model, shows no score, and has its own rate limit (10 calls per 10 minutes per user).

## Project status

The application is a prototype. Consult the current source, configuration, tests, GitHub pull requests, and [verification workflow](.github/workflows/verify.yml) for its current state. The [dependency audit notes](docs/dependency-audit-exceptions.md) record dated reviews; rerun the audits to check current advisories. See [DESIGN.md](DESIGN.md) for how the system is structured and why. [Job board sourcing research](docs/research/job-board-sourcing-research.md) records how Matches job sourcing works today and the staged options for expanding board coverage.

## Local setup

Use Node.js 24.12 or later for the web app. Firebase Functions use Node.js 22.

```bash
npm install
npm run dev
```

Open the local Vite URL shown in the terminal. Live profile generation and job evaluation require Firebase client config, Firebase Auth, App Check, and a server-side `GEMINI_API_KEY` secret.

## Build

```bash
npm run build
```

Set `VITE_FIREBASE_APPCHECK_SITE_KEY` in the build environment or in the Git-ignored `.env` file in the checkout you are building. Use the public reCAPTCHA Enterprise site key registered for the deployed web app in Firebase App Check. Vite embeds this value at build time and rejects builds with a missing or blank value. The build is emitted to `dist/`.

Set `VITE_FIREBASE_APPCHECK_SITE_KEY=ci-smoke-test-placeholder` and run `npm run build:smoke` to build the local sample fixture into `dist-smoke/`. Run `npm run smoke` against that fixture. Release builds reject the placeholder. App Check registration and token acceptance must be verified against the deployed app.

## Environment variables

For live localhost development, copy `.env.example` to `.env` and fill in the Firebase client settings. On Firebase Hosting, the browser loads those client settings from `/__/firebase/init.json`. The App Check site key is configured separately: Vite embeds `VITE_FIREBASE_APPCHECK_SITE_KEY` in the Hosting release bundle.

Do not put paid model API keys in frontend variables such as `VITE_*`. The `VITE_FIREBASE_*` values are public Firebase client config, not model secrets.

Set the Gemini key as a Firebase Functions secret:

```bash
firebase functions:secrets:set GEMINI_API_KEY --project cogfit-jobs
```

The function defaults to `gemini-3.6-flash`, the intended evaluator model. Search grounding and other tools are not enabled in the function, so the evaluator should only make standard model calls unless the function code is intentionally changed later. Its request configuration omits Gemini 3.6-unsupported sampling parameters. A configured `GEMINI_MODEL` Functions parameter overrides this default. When updating an existing deployment, set that parameter to `gemini-3.6-flash` during the Functions deploy; changing the source default alone does not replace an existing override.

## Required Firebase setup

Enable these before deploying live evaluation:

- Firebase Authentication with Email/Password sign-in.
- Firebase App Check for the web app using reCAPTCHA Enterprise.
- Firestore in Native mode for daily usage counters.
- Firestore security rules deployed from `firestore.rules`.
- Google Cloud billing budget alerts.
- Google AI Studio or Gemini API budget and usage limits.

All callable functions enforce:

- signed-in non-anonymous user required
- valid App Check token required
- replay-protected limited-use App Check tokens
- `maxInstances: 1`
- 256 MiB memory
- request size limits

The two Gemini callable functions (`generateProfile`, `evaluateJob`) additionally enforce:

- 60 second timeout
- daily per-user quota, source default `5` live Gemini calls per user (`USER_DAILY_EVALUATION_LIMIT`)
- daily global quota, source default `50` live Gemini calls across non-admin users (`GLOBAL_DAILY_EVALUATION_LIMIT`)
- model output token cap

The matching function (`findMatchingJobs`) has a 30 second timeout and a per-user rate limit instead of quota counting. It never calls the model.

Admin users can be exempted from the live Gemini quota checks by either setting a Firebase Auth custom claim of `admin: true` or by configuring the server-only `ADMIN_EMAILS` Functions parameter as a comma-separated email list. Do not put admin emails in frontend code. If you use a local Functions env file for this parameter, keep it out of Git.

## Firebase Hosting and Functions

This structure is compatible with Firebase Hosting. A typical setup is:

```bash
npm run build
firebase deploy --only hosting,functions --project cogfit-jobs
```

Hosting uses `dist` as the public directory and rewrites SPA routes to `index.html`. The Hosting predeploy hooks rebuild and scan `dist` in the deployment checkout. Supply the same registered site key and build configuration for the predeployment verification and the deploy command.

Before deploying a public web artifact from this workspace, run:

```powershell
powershell -ExecutionPolicy Bypass -File <path-to-predeploy-secret-scan.ps1> -Path (Get-Location).Path
```

On macOS or Linux, run an equivalent secret scan (or `npm run scan:secrets`) covering source and built `dist/` assets. Do not deploy if the scan reports browser-exposed secrets or direct browser calls to paid model APIs.

## Prototype boundaries

- No paid features.
- No general scraping. Matches pulls only configured public Ashby boards server-side through protected functions.
- No employer claims are generated.
- Profile synthesis and job report scoring are generated by protected live evaluator functions and must remain explainable. Matches ranking uses deterministic server-side rules, never a model score, and internal ranking points are never shown.
- If evidence is missing, confidence is lowered and the report names what is missing.
- Login protects the live API path and profile-scoped Firestore storage.
- Firestore stores data under `/users/{uid}/profiles/{profileId}` with evaluations under `/users/{uid}/profiles/{profileId}/evaluations/{evaluationId}`.

## Historical note: Svelte migration experiment

[PR #2](https://github.com/Angry-TacoZ/cogfit-jobs/pull/2) explored replacing the React frontend with Svelte while preserving the existing workflows. The experiment was not merged; its source remains available in the PR and its [last commit](https://github.com/Angry-TacoZ/cogfit-jobs/commit/51d2665581cc98c7cc7f19dd0f140d85019d1142).

An independent comparison on October 28, 2026 used React base `19b87c2` and the earlier Svelte revision `618ff88` with Node 24.13.1, npm 11.8.0, and Vite 7.3.7. The entry JavaScript bundle decreased from 386,546 to 253,334 bytes uncompressed (34.46%) and from 121,221 to 84,456 bytes gzipped (30.33%). Seven fixed local UI cases passed for each version (14/14 checks). The [bundle measurements](docs/evaluations/svelte-pr-2/efficiency-results.json) and [individual UI results](docs/evaluations/svelte-pr-2/ui-results.json) are preserved in this repository.

Those figures measure delivered JavaScript size, not runtime speed, memory, or API cost. Live signed-in Firebase, App Check, paid model calls, real DOCX import, and clipboard permissions were not exercised. The comparison applies to `618ff88`, not the final PR commit. The final revision `51d2665` added Svelte-specific linting and source secret scanning and passed [CI](https://github.com/Angry-TacoZ/cogfit-jobs/actions/runs/40637073243); its [independent review](docs/evaluations/svelte-pr-2/review-51d2665.json) was blocked because the isolated local execution environment was unavailable, so parity and bundle figures were not independently remeasured for that revision. Neither review establishes full production readiness.

The [comparison script](docs/evaluations/svelte-pr-2/compare-ui.mjs) preserves the earlier UI cases, with its original machine-specific checkout paths replaced by two arguments and its output placed in a unique temporary directory. To reproduce on Windows, prepare separate checkouts of base `19b87c2` and candidate `618ff88`, run `npm ci` and `npm run build` in each, install Playwright Chromium, then run `node docs/evaluations/svelte-pr-2/compare-ui.mjs <absolute-base-path> <absolute-candidate-path>`. It uses local ports 43991 and 43992 and prints its evidence directory. Inspect the resulting JSON for individual pass/fail outcomes.
