# CogFit Jobs design

This document explains how CogFit Jobs is put together, why it is built that way, and where the boundaries are. It describes the system on the `main` branch. Work that exists only in draft pull requests is marked as planned, not live.

Companion documents:

- [README.md](README.md) covers setup, building, and required Firebase configuration.
- [AGENTS.md](AGENTS.md) holds the standing rules for anyone changing this code.
- [docs/HANDOFF.md](docs/HANDOFF.md) holds current status: active branches, recent verification, and next tasks. Status changes often. This design document changes only when the structure changes.

## The mental model

Think of the system as a small office with three parts:

1. **The shopfront** is the web page in the visitor's browser. People type, paste, and read reports here. Nothing secret lives here.
2. **The back office** is a set of server functions. Only this part may talk to the paid AI model. It also checks identity, usage limits, and input sizes before doing expensive work.
3. **The filing cabinets** hold saved data. One cabinet sits in the visitor's browser for fast local access. One cabinet sits in the cloud database, locked to each user's own drawer.

Where the analogy stops: the shopfront is not a separate program. It is one web app that also keeps a local cache. The back office cannot show anything to the user directly. It only answers the shopfront's requests.

## Words used in this document

- **Frontend**: the part that runs in the browser. In this repo it is React code under `src/pages` and `src/components`.
- **Backend**: the part that runs on Firebase servers. In this repo it is Cloud Functions under `functions`.
- **Callable function**: a backend function designed to be called from the browser over HTTPS. Each call carries the signed-in user's identity.
- **Firestore**: the cloud database. Data is stored as documents inside named collections, like folders inside folders.
- **localStorage**: storage inside one browser on one device. It survives page reloads but not a different browser or device.
- **App Check**: a Firebase service that checks a request really comes from this app, using a Google reCAPTCHA Enterprise token. It is a bouncer at the door, not a user identity.
- **Quota**: a maximum number of expensive calls per day. One quota per user, and one global quota across users.
- **Evidence**: facts about a person or a job that a report can point to. Profile evidence and job evidence are treated separately. See the evidence model below.
- **Adapter**: a small translator that turns one job board's format into this project's standard job shape. Adapters exist. Nothing calls them yet. See job discovery below.
- **Normalized**: converted to one standard shape, with the same field names and limits, no matter where the data came from.

## What the system does

CogFit Jobs compares a pasted job ad against a work-fit profile. The profile captures how a person works: what energizes them, what drains them, what they have built, and what constraints they carry. The comparison is weighted toward work style and cognitive fit, not toward resume keyword matching.

The user journey has five steps:

1. **Build a profile.** The user answers 24 work-fit questions in `src/pages/ProfileIntake.jsx`. They may also upload a resume. Resume text is processed in the browser, reduced to retained evidence, and the raw resume text is not kept in storage.
2. **Generate the profile.** A first draft is produced locally in the browser. Then a protected server function asks the AI model to produce the final profile. If the live call fails, the local draft is kept and labeled as a local first pass.
3. **Paste a job ad.** On the evaluator page, the user pastes a full job ad. The app guesses the job title and company from the pasted text and shows both in editable fields, so a wrong guess can be fixed before anything is saved.
4. **Generate the report.** The evaluator sends the profile evidence and the job ad to the protected server function. The model returns scores with reasons. The report shows role fit, callback likelihood, cognitive fit, workstyle risk, systems match, skills evidence, and confidence, each with written explanations.
5. **Keep and revisit reports.** Reports are saved in the browser cache at once, and under the user's account in the cloud when signed in. The Results page can switch between past evaluations.

Samples keep this journey usable without an account. Sample jobs fill the evaluator with fixed example ads. Sample reports are stored locally only and never call the AI model.

## The browser part: pages

The frontend is a single-page app. The page address uses a hash, such as `#/evaluator`. The router in `src/App.jsx` picks one component per hash route. Unknown routes fall back to the home page.

| Route | File | Purpose |
| --- | --- | --- |
| `#/home` | `src/pages/HomePage.jsx` | Landing page, sample shortcut, profile entry point |
| `#/profile` | `src/pages/ProfileIntake.jsx` | Questionnaire, resume upload, sign-in panel, profile generation |
| `#/evaluator` | `src/pages/JobEvaluator.jsx` | Paste a job ad, sample buttons, generate a report |
| `#/results` | `src/pages/ResultsPage.jsx` | Scored report view, past evaluations switcher, feedback buttons |
| `#/methodology` | `src/pages/Methodology.jsx` | Plain-language explanation of the scoring approach |
| `#/data` | `src/pages/DataNotice.jsx` | Data handling notice linked from account creation |
| `#/admin` | `src/pages/AdminDashboard.jsx` | Admin summary of feedback, fed by a protected function |

Shared building blocks live in `src/components`: buttons, score cards, section panels, the sign-in panel, and a decorative motion mark. Shared logic lives in `src/lib`: storage, inference of job title and company, profile drafting, resume handling, and the bridge to the server functions.

## The server part: functions

All backend entry points are callable functions in `functions/index.js`. A callable function receives the caller's identity and is rejected before work starts when the caller is not properly signed in or App Check fails.

| Function | Purpose | Talks to the AI model |
| --- | --- | --- |
| `generateProfile` | Builds the final work-fit profile from questionnaire answers and resume evidence | Yes |
| `saveProfile` | Saves profile, answers, and resume evidence under the user's account | No |
| `evaluateJob` | Scores one job ad against one profile and returns the full report | Yes |
| `saveEvaluation` | Saves one evaluation plus its job ad under the user's profile | No |
| `getUserEvaluations` | Loads up to 12 saved evaluations for the signed-in user | No |
| `saveFeedback` | Saves one accuracy feedback choice for an evaluation | No |
| `getAdminFeedbackSummary` | Summarizes feedback for admin accounts | No |

Two of the seven functions call the AI model. Both go through the same protections: signed-in non-anonymous user required, valid App Check token required, one server instance at a time, a time limit, a memory limit, daily quotas, request size limits, and a cap on model output length. Exact per-function settings live in `functions/index.js`. The shared caps are enforced in `functions/payloadValidation.js`. Examples: job description at most 12,000 characters, interest notes at most 1,000, profile answers at most 18,000.

The model name defaults to `gemini-3.6-flash` through a server-side parameter. The API key is a Firebase secret named `GEMINI_API_KEY`. It exists only on the server. Browser code never receives it, and no paid model call is made from the browser.

## Where data lives

### In the browser

| Key | Contents |
| --- | --- |
| `cogfit.generatedProfile` | The generated work-fit profile |
| `cogfit.profileAnswers` | Questionnaire answers |
| `cogfit.resumeEvidence` | Retained resume evidence, with personal details removed |
| `cogfit.evaluations` | Saved reports, newest first, at most 12 kept |
| `cogfit.feedback` | Local feedback choices |

Two values travel through `sessionStorage` instead. Session storage survives a reload in the same tab but is cleared when the tab closes. They are the pending sample job and the pending sample id, used to hand a sample from the home page to the evaluator page. Raw resume text is kept in memory only and is removed from storage after import.

### In the cloud

Firestore data is user-scoped. The shape is:

```text
users/{uid}/profiles/{profileId}
  profile, answers, resumeEvidence, timestamps
  evaluations/{evaluationId}
    evaluation, jobAd, createdAt
  feedback/{feedbackId}
usageCounters/{counterId}
```

Security rules in `firestore.rules` allow a signed-in user to read and write only inside their own `users/{uid}` subtree. The usage counter documents deny all direct client access. Only the server functions, running with admin rights, may update counters.

Evaluations are the one record type that lives in both places by design. The browser saves first, so a report is never lost because the network failed. The cloud save runs second and its failure only logs a warning. On the Results page, cloud evaluations load in the background and merge with the local list. De-duplication is by evaluation id. The merged list is capped at 12 and written back to the browser cache, so corrected cloud data also corrects the local copy.

## The evidence model

Two kinds of evidence are kept apart on purpose:

1. **Questionnaire evidence** comes from the 24 work-fit answers. It supports judgments about cognitive fit, sustainability, autonomy, interaction load, communication mode, and environment fit.
2. **Resume evidence** comes from the uploaded resume. It supports qualifications, skills, tools, and project facts. Personal identifiers are removed before anything is retained.

The separation exists because a resume says what a person has done. It does not say how different work feels to them. Mixing the two would let resume wording silently drive workstyle judgments. The generated profile keeps the two streams labeled, and server validation rejects payloads that blur required fields.

Profile generation follows the same split. `src/lib/profileScoring.js` builds a local draft from the answers. The `generateProfile` function then sends the draft, the answers, and the resume evidence to the model for a final profile. If that call fails, the draft is kept and the UI labels it as a local first pass with the live error named. Nothing is silently upgraded.

## The job evaluation flow

1. The user pastes a job ad. `inferJobMeta` in `src/lib/jobMeta.js` guesses the title and company. The guesses fill editable fields. A manual edit is protected from later re-guessing while typing continues. A reset button re-guesses from the current text.
2. On generate, blank fields fall back to `Pasted job ad` and `Unknown company`. The title cannot be blank, because server validation requires it.
3. The browser calls `evaluateJob` with the profile evidence and the job object. Server validation rejects unknown keys, oversized text, and missing required fields before any model call.
4. The server builds one prompt containing the evidence JSON and the job JSON, then asks the model for exactly one JSON object matching the report shape.
5. The server normalizes that object: scores must be numbers, required text fields must exist, lists are capped. The stored title and company come from the submitted job, not from the model's reply.
6. The browser saves the returned report locally at once. It then tries the cloud save. Cloud failure does not lose the report.
7. The Results page renders the report. Scores are always shown with their written reasons, the assumption list, and the missing-information list. When evidence is thin, confidence is reported lower and the gaps are named.

Sample reports skip steps 3 to 6. One deliberate exception to the flow above: typing in the paste box or editing title and company after loading a sample turns sample mode off. The report then runs as a custom ad through the live path.

## Past evaluations and labels

Each dropdown entry is one standardized label built by `formatEvaluationLabel`: `Job title at Company - Mon D, YYYY`. The date appears only when the saved evaluation carries a valid creation time. Very long titles are cut at a word boundary for the dropdown. The full report heading is not cut.

The title and company values in old entries are whatever was stored when the evaluation was created. Evaluations created before the inference improvements can therefore carry first-line guesses as their title. Browser-only copies store no job text, so those values cannot be re-derived on the client. Cloud copies do store the job ad server-side. A planned change, drafted separately, re-derives title and company from that stored text when history loads. Until that lands, the label format is standardized but the stored values are historical.

## Job discovery: built domain, no wiring yet

The `functions/jobDiscovery` folder contains a finished translation layer and nothing that calls it:

- One adapter per job board source: Greenhouse, Lever, and Ashby, under `functions/jobDiscovery/adapters`.
- One standard output shape enforced by `functions/jobDiscovery/normalizedJob.js`. Every adapter must produce the same fields: title, company name and identifier, urls, location, department, employment type, posted date, and description text.
- Posting-date meaning differs by source and is preserved, not blended. Greenhouse uses first published. Lever uses created time. Ashby uses last published, so a republished Ashby job shows a newer date.
- Text cleanup helpers live in `functions/jobDiscovery/text.js`.
- Fixtures for each board live under `functions/jobDiscovery/__fixtures__`. Tests replay those fixtures. No test makes a network call.

There is no fetcher, no schedule, and no user interface for discovery on `main`. Nobody downloads board listings yet. The Ashby public endpoint needs no API key: one anonymous server-side request per company board. Wiring decisions for fetching, configuration storage, and ranking are open work, not settled design. Treat any matching or ranking behavior described elsewhere in draft work as planned until it merges.

## Security boundaries

The boundary that matters most: paid model access has exactly one door, and it is on the server.

1. The Gemini API key is a server secret. Browser code never receives it. No model call originates in the browser.
2. Both model functions require a signed-in, non-anonymous user and a valid App Check token before doing any work.
3. Daily quotas cap model use per user and globally. Admin accounts can be exempted by a server-side setting only. Admin emails are never placed in frontend code.
4. Server validation rejects unknown request keys and oversized fields. Character caps include job description 12,000, notes 1,000, profile text 16,000, answers 18,000, and evaluation evidence 48,000.
5. Firestore rules restrict every user to their own subtree. Usage counters deny direct client access entirely.
6. Public Firebase client configuration values are identifiers, not secrets. The App Check site key is also public by design. It is still treated carefully: release builds require the registered nonblank key, and the placeholder key is rejected outside smoke builds.
7. Secret scanning runs in CI on source and on the built smoke bundle. Hosting deployment rebuilds and rescans through predeploy hooks. A bundle containing a model key or a direct paid-model call path blocks deployment.

## Build, deploy, and continuous checks

- **Build.** Vite turns `src` into static files in `dist`. The browser bundle embeds the public App Check site key at build time.
- **Smoke build.** A second build mode writes `dist-smoke` with a placeholder key. It exists so automated browser tests can run without real credentials.
- **Hosting.** Firebase Hosting serves `dist` and rewrites page routes to `index.html`. Deploys run the build and the secret scan again as predeploy hooks.
- **Functions.** Functions deploy from the `functions` folder on Node.js 22. Hosting and Functions deploy separately. A frontend-only change needs only a Hosting deploy. A functions change needs a Functions deploy, and vice versa.
- **CI.** The verify workflow in `.github/workflows/verify.yml` runs lint, unit tests, the smoke build, secret scans, the browser smoke test, a Firestore emulator smoke test, and two dependency audit gates. The audit gates fail on high or critical findings. Moderate findings pass and are tracked in `docs/dependency-audit-exceptions.md`.

## Testing

- **Unit tests** run under Vitest. Files named `*.test.js` sit beside the code they cover in `src/lib`. Script tests sit in `scripts`. Server-side validation has its own tests, including agreement checks where browser and server share a rule.
- **Browser smoke** in `scripts/smoke-test.mjs` drives the real built app with Playwright: home page, sample report, evaluator paste and edit flows, results navigation, and profile screens. It runs against the smoke build, so it proves layout and flow, not live model behavior.
- **Firestore emulator smoke** runs only in CI. It proves rules and client wiring against a local emulator.
- **Not covered by automation:** live model quality, App Check token acceptance against the deployed app, and signed-in cloud round trips. Those need a real deployed session and are verified by hand after deploys. The handoff doc records those checks.

## Decisions and tradeoffs

1. **Model calls stay server-side.** Cost: more moving parts, quotas, and validation code. Benefit: the paid key never reaches a browser, and every model call is authenticated, capped, and validated first.
2. **Resume evidence and questionnaire evidence stay separate.** Cost: two parallel shapes to maintain. Benefit: workstyle judgments cannot silently become resume keyword matching.
3. **Scores must explain themselves.** Every score carries written reasons, an assumptions list, and a missing-information list. Thin evidence lowers confidence instead of producing false precision. Cost: reports are longer and the model must fill more fields.
4. **No pretend scoring.** The main product path never substitutes a local or mock score for a live evaluation. Samples are labeled samples. A failed live profile generation falls back to a clearly labeled local draft, never to a silent fake.
5. **Save locally first, cloud second.** Cost: two copies to merge. Benefit: a report survives network failure, and cloud history repairs local copies when it loads.
6. **Hash routing.** Page addresses look like `#/evaluator`. Cost: less pretty URLs. Benefit: static hosting needs no server route configuration beyond one rewrite.
7. **Editable guessed labels.** Title and company guesses are shown and editable because inference from scraped job pages is fallible. Cost: an extra form field pair. Benefit: the mistake the guess makes is visible and fixable before it is saved forever.
8. **Discovery is a domain layer first.** Adapters and the standard shape exist and are tested. Fetching, scheduling, storage of board configuration, and ranking are deliberately not wired yet. Cost: the layer can drift from real board payloads until a live probe checks it. Benefit: the risky parts get designed against real response shapes, not invented ones.

## Known limits

- This is a prototype. Setup and deployment requirements live in [README.md](README.md).
- Old evaluation labels keep their stored title and company values. See past evaluations above.
- Job discovery adapters have fixture tests only. No live board has been validated against them in CI.
- Live signed-in behavior, including App Check acceptance and cloud save and load round trips, is verified manually after deploys, not by automation.
- The Svelte frontend experiment was not merged. Its measurements and review live in [README.md](README.md) under the migration section.

## File map

| Path | What lives there |
| --- | --- |
| `src/pages` | One file per page route |
| `src/components` | Shared UI pieces: buttons, score cards, panels, sign-in panel |
| `src/lib` | Storage, job title inference, profile drafting, resume handling, browser-to-server bridge, and their tests |
| `src/data` | Sample profiles, sample jobs, sample evaluations |
| `functions/index.js` | All seven callable functions and their limits |
| `functions/payloadValidation.js` | Server-side request and response validation with size caps |
| `functions/jobDiscovery` | Board adapters, the standard job shape, and text helpers |
| `scripts` | Browser smoke test, secret scanner, and script tests |
| `docs/HANDOFF.md` | Current status, decisions log, and verification record |
| `docs/dependency-audit-exceptions.md` | Dated dependency audit snapshots and the tar compatibility record |
| `.github/workflows/verify.yml` | The full CI gate list |

## Updating this document

Update this file when structure changes: a page or function is added or removed, data moves, a boundary changes, or a planned item here starts shipping. Leave day-to-day status in the handoff doc. Every factual claim here should be checkable in the code at the commit that changed it.
