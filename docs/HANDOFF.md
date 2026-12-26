# CogFit Jobs handoff

Last verified: 2026-12-04 (live App Check, evaluator, and report save; earlier workstream entries retain their recorded dates)

## Goal

CogFit Jobs is a public job-fit evaluator for nontraditional candidates. It compares job requirements with career evidence, cognitive and workstyle preferences, constraints, and likely day-to-day demands. The product should remain narrow, explainable, privacy-conscious, and useful without pretending to predict hiring outcomes.

This is the single cross-surface handoff for the entire CogFit Jobs repository. Update its active-work sections as branches and priorities change instead of creating separate handoff files for individual PRs.

## Current status

- Repository: `Angry-TacoZ/cogfit-jobs`
- Default branch: `main`
- Frontend: React and Vite with clean CSS.
- Backend: Firebase Authentication, App Check, callable Cloud Functions, Firestore, and Firebase Hosting.
- Live profile generation and job evaluation use Gemini through protected server functions. The browser must never receive the Gemini key.
- PR #5 merged into `main` as `3716e65`. GitHub Actions now runs lint, tests, production build, public secret scanning, and the Playwright smoke workflow on pull requests and pushes to `main`.
- The post-merge `Verify` run for `3716e65` completed successfully.
- PR #6 merged dependency-security fixes into `main` as `43c12d0`. Both npm audits report zero vulnerabilities, and CI now fails on high or critical audit findings.
- The post-merge `Verify` run for `43c12d0` completed successfully.
- PR #1 merged into `main` as `6e6fe17`. Resume-first onboarding is deployed, including PII-redacted retained evidence, a 5 MB upload limit, resume replacement for existing profiles, and a distinct resume/questionnaire evidence contract for profile generation, job evaluation, and cloud persistence.
- Draft PR #2, `codex/svelte-migration`, is an independent frontend migration proposal.
- Active local work, `codex/progressive-onboarding`, is stacked on PR #1 and redesigns onboarding around an early Provisional Analysis followed by progressive completion of all 24 questions.
- PR #2 and progressive onboarding are not treated as deployed behavior until they merge and are deployed from a reviewed source state.
- PR #7 merged the resume evidence limit fix into `main` as `807cec7`. Hosting and all callable Functions were deployed from verified `main` commit `0da6397` on 2026-08-20. A signed-in resume replacement still needs a production retest before the original user report is considered fully closed.
- Draft PR #12, `codex/fix-firestore-profile-save`, diagnoses a signed-in profile-save failure after resume import. Production logs show `generateProfile` returned 200, then `saveProfile` returned 500 because Firestore's gRPC metadata plugin rejected the runtime metadata response. The branch switches the Admin Firestore client to its supported REST transport, preserving existing authentication, App Check, validation, quota, and document behavior. Its GitHub Actions Verify run `33907809309` passed, including a Firestore emulator write/read/delete check.
- PR #20, `codex/npm-audit-fixes`, merged on 2026-10-21 as `f09f103`. Its temporary Braces exception was based on GHSA-vfj7-8cjw-p6xm, which GitHub withdrew on 2026-10-23 as not practically exploitable. PR #21 removed that obsolete exception while retaining audit-ci's high threshold without an allowlist.
- Security and monitoring PR #21, `codex/vite-security-monitoring`, merged into `main` on 2026-10-25 as `b53ee12`. It updates Vite and compatible dependencies, configures weekly Dependabot monitoring for root npm, Functions npm, and GitHub Actions, and schedules the existing verification workflow. GitHub Dependabot alerts and security updates are enabled. The raw root audit has five moderate findings remaining in Firebase CLI development tooling; npm's suggested automatic fix requires a major Firebase Tools downgrade. The Functions tree has one moderate `qs` advisory; the high-severity CI threshold passes. Dependabot PRs #22, #23, and #24 were closed as superseded after their exact updates landed in `main`.
- Draft PR #13, `codex/add-job-discovery-domain`, is rebased onto current `main` at `19b87c2`. It preserves ATS-specific posting-date semantics: Greenhouse `first_published`, Lever `createdAt`, and Ashby `publishedAt` (last published). Local canonical verification and `audit:ci` pass on the revised worktree; GitHub Actions for the new head remains pending.
- Draft PR #51, `codex/standardized-evaluation-labels`, is based on `main` at `18bdbd3` and standardizes Past evaluations labels as `Job title at Company - Mon D, YYYY`. New `src/lib/jobMeta.js` infers title and company from labeled lines, split first lines, and hiring sentences instead of the first pasted line, and the evaluator adds editable Job title and Company fields that preserve manual edits. Local verification after review fixes: lint passed, 17 files / 107 tests passed (36 `jobMeta` tests), smoke build and both secret scans passed, the extended browser smoke passed (paste auto-fill, manual-edit preservation, reset, maxlength, and sample-mode-loss checks are now committed in `scripts/smoke-test.mjs`), and a 13-check Playwright probe passed the paste, manual-edit, and dropdown-label flow. A 2-subagent review panel led to fixes for the 160-character manual-field limit, tagline and prose split hijacks, hiring-sentence boundaries, locations and employment types taken as companies, salary and label-prefix title lines, stale manual edits (reset button plus clear-text reset), silent sample-mode loss (status notice), hyphen-form label duplication, long-company truncation, and stale sample dates. Root `audit:ci` and the Functions high audit currently fail on pre-existing advisories with no dependency changes in the PR (GitHub reports 63 open vulnerabilities on `main`); the Firestore emulator smoke remains CI-only locally. Old saved evaluations keep their stored title and company and gain only the standardized formatting and date. PR #51 merged to `main` as merge commit `7726765` on 2026-12-26 and deployed to Firebase Hosting from that tree: release build and repo secret scans passed, the Codex predeploy scanner passed, and live `https://cogfit-jobs.web.app` serves `assets/index-ClDlNv3D.js` with SHA-256 matching the local `dist` build. PR #51 CI passed lint, unit tests, smoke build, secret scans, browser smoke, and the Firestore REST smoke; only the pre-existing dependency audit steps failed. Functions were not redeployed because PR #51 changes no Functions code.
- Draft PR #55, `docs/design-md`, adds a root `DESIGN.md` describing the system on `main`: three-part mental model (browser frontend, server functions, local plus Firestore storage), page and function maps, data locations, the questionnaire/resume evidence split, the live evaluation flow, past-evaluation labels and their stored-value limit, the unwired job-discovery domain layer, security boundaries, build/deploy/CI, testing coverage and gaps, decisions with tradeoffs, and known limits. Claims were checked against code at `2a7a498`; draft-only work (relabeling, Ashby matching) is marked planned, not live. All internal links resolve; no code or config changed. PR #55 merged to `main` as merge commit `50f4920` on 2026-12-26 and deployed to Firebase Hosting from that tree (docs-only; bundle `assets/index-ClDlNv3D.js` byte-identical to the prior live build, SHA-256 verified live). PR #55 CI passed lint, tests, build, scans, browser smoke, and the Firestore REST smoke; only the pre-existing dependency audit failed. Functions were not redeployed because PR #55 changes no Functions code.
- PR #46 merged to `main` as merge commit `337d944` on 2026-12-26 after a 2-person panel block, fixes, recheck, wording fixes, and final confirmation approve from both reviewers. It was rebased onto `main`, the Vite lock was updated to 7.3.8 for GHSA-p4f5-76q4-ffq7, and locked node-gyp moved to 13.2.0 so the tar 8 streaming path works. Deployed Functions and Hosting from that tree: all seven functions updated on Node.js 22, Hosting bundle byte-identical to the prior live build with SHA-256 verified live. Root audit now reports 0 high and 0 critical (21 moderate remain by policy); Functions audit reports 0 high and 0 critical (7 moderate). Archive CI jobs pass on Node 22 and 24. The Functions deploy used a local git-ignored `functions/.env` carrying the documented defaults (`GEMINI_MODEL=gemini-3.6-flash`, daily limits 5 per user and 50 global) plus the admin-emails value supplied by James through a private prompt; the file stays local and uncommitted.
- Draft PR #54, `fix/relabel-past-evaluations`, follows a live-site video report showing Past evaluations labels still carrying old first-line titles (`Job details`, `About the job at ...`, `Position: ...`) and `Unknown company`. `getUserEvaluations` now passes each stored evaluation through `relabelEvaluation` in new `functions/jobMeta.js` (CommonJS mirror of `src/lib/jobMeta.js`), re-deriving title/company from the stored cloud `jobAd` description when the stored title matches the old first-line extraction signature or looks junk-like, filling unknown companies, and preserving manual titles. Client inference also rejects `About the job` openers and reads companies printed before the title. Local verification: focused 46 of 46, full suite 18 files / 117 tests, lint and syntax checks, smoke build, both secret scans, and browser smoke passed. Deploying it needs Functions plus Hosting. Browser-only evaluations without a stored job ad keep PR #51 formatting only. PR #54 merged to `main` as merge commit `1af8220` on 2026-12-26 after rebase, a 2-person panel block, fixes, rechecks, and final confirmation approve from both reviewers. Deployed Functions and Hosting from that tree: all seven functions updated on Node.js 22, live bundle `assets/index-nTCRwzby.js` SHA-256 verified live. Signed-in cloud history now relabels on load from stored job ads; browser-only copies keep the PR #51 formatting only.
- PR #52, `codex/ashby-job-matching`, adds deterministic Ashby job matching: a server-side pull of public job boards, workstyle-and-cognitive-primary matching against a signed-in user's saved profile, a Matches page reachable from the main navigation, and a direct report flow where Generate report runs the existing live evaluation from the matched job and lands on the Results page behind a spinning-cog Processing overlay (no paste step). A 2-person review panel ran four rounds (block, fixes, confirmations, flow-change review); final head `b829d33` carries approve from both reviewers with full local suite 172/172 and lint clean. PR #52 merged to `main` as merge commit `99de4f2` on 2026-12-26 after a conflict-free rebase onto current main (head `bdd9c85`, code byte-identical to the approved `b829d33`), panel re-confirmation approve from both reviewers, and green CI on the final head (main Verify plus archive Node 22 and 24). Deployed Functions and Hosting from that tree: `findMatchingJobs` created and the seven existing functions updated on Node.js 22, live bundle `assets/index-Dgkg_iSk.js` SHA-256 verified live against the local build. A signed-in end-to-end live run (Matches pull, Generate report, save) still needs James's own signed-in session to verify.

- Draft PR #52 for deterministic Ashby job matching (`codex/ashby-job-matching`, based on `main` at `2a7a498`) adds a protected `findMatchingJobs` callable that pulls the public Ashby posting API server-side and ranks jobs with pure workstyle-weighted rules (`functions/jobDiscovery/companyConfig.js`, `ashbyFetcher.js`, `matcher.js`) behind a dedicated matches page at route `matches` (`src/pages/MatchesPage.jsx`). Resume keyword overlap is capped as a small tiebreaker (6 points against roughly 55 points of positive workstyle signal), suggestions carry workstyle reasons and cautions only, and internal ranking points are stripped before the response. No Gemini call, no quota consumption, and no Firestore access in this path; picking a job stores it under `cogfit.pendingJob` and routes to the existing evaluator, so the live report still comes from `evaluateJob`. The separate Home-page Explore matches button PR will point at route `matches` during integration. Local verification at implementation time: lint passed, 18 test files / 123 tests passed (16 new `ashbyMatching` tests), smoke build with the CI placeholder App Check key passed, both secret scans passed, and the browser smoke passed. A live anonymous probe of the Ashby board returned 57 listed jobs with `id`, `publishedAt`, `isListed`, and `workplaceType` fields matching the normalizer. Not deployed; merge and deployment still need explicit approval.

## PR #43: App Check release build

The deployed bundle omitted `VITE_FIREBASE_APPCHECK_SITE_KEY`. The browser stopped before calling the protected Firebase Functions. Sign-in and sample reports still worked. Profile generation fell back to local scoring, cloud profile save failed, and a custom job ad could not produce a live report.

The release build now requires a nonblank site key and rejects the CI placeholder. Browser initialization trims the key as the build check does. Explicit smoke builds use `dist-smoke/`, outside Hosting's `dist/`. Hosting predeploy rebuilds and scans `dist/`. The key already registered for the web app is the required public build input. A build check establishes presence, and production token exchange establishes whether App Check accepts the configuration.

Local verification passed for lint, 71 tests, the registered-key release build, the sample browser smoke, the Firestore REST emulator smoke, both audit gates at their configured thresholds, and public secret scans. The Firebase CLI's Hosting lifecycle was exercised locally against the repo's hooks. A rejected placeholder stopped the build before scanning. An intentionally flagged fixture copied into `dist/` correctly stopped predeploy at the scan. With the fixture removed, the hooks rebuilt and scanned a clean bundle containing the registered public key. No production model calls or deployment were made in this pass.

The [production incident report](evaluations/live-evaluator-incident-2026-12-04.md) records the Hosting release, the separate Gemini token-cap failure, the evaluator-only fix, and the signed-in QA results.

### After an authorized Hosting deployment

- [x] Record the release ID, verified Git revision, and artifact identifier. All seven live files matched the verified bundle.
- [x] Verify that a protected callable accepts Auth and App Check from an ordinary signed-in QA account. Production logged both as valid.
- [ ] Verify sign-in and App Check in a fresh session without previous browser data.
- [ ] Generate a new live profile from labeled QA evidence. Confirm the UI uses live generation and reports a successful cloud save.
- [x] Submit a distinguishable custom job ad with a known mismatch. Live evaluation flagged mandatory travel against the QA profile and the cloud save callable returned HTTP 200.
- [ ] Submit report feedback and verify its cloud persistence.
- [ ] In a fresh browser session with no prior local data, sign in again and confirm the same profile, report, and feedback are retrieved from the account. Reload and confirm the same results remain available.

## Decisions

### Durable project decisions

- Keep paid model calls and secrets server-side.
- Preserve authentication, App Check, quotas, request validation, safe errors, and Firestore access controls around live evaluation.
- Keep scoring explainable, lower confidence when evidence is missing, and state assumptions explicitly.
- Keep resume evidence distinct from questionnaire evidence.
- Resume evidence should support qualification, skills, ATS, and callback analysis.
- Questionnaire evidence should support cognitive fit, sustainability, autonomy, interaction, communication, and environmental fit.
- Do not silently treat missing evidence as negative evidence.
- Do not add paid features, scraping, job-board integrations, or fake employer claims to the current product.

### Active progressive-onboarding decisions

- Preserve all 24 existing work-fit questions.
- Ask six core questions before a clearly labeled Provisional Analysis.
- Offer the remaining 18 questions as short named modules.
- Label analysis as Full only after all 24 questions are answered.
- Use `sessionStorage` for signed-out onboarding. Keep raw resume text in memory only.
- Present account creation after the first personalized result as the way to save and sync.
- Keep protected live Gemini evaluation behind the existing signed-in path.
- Reuse PR #1's resume extraction rather than duplicating it.

## Changed files

### Active progressive-onboarding work

- Flow and provisional scoring: `src/pages/JobEvaluator.jsx`, `src/lib/onboarding.js`
- Session privacy and promotion: `src/lib/storage.js`
- Evidence contract and evaluator boundary: `functions/index.js`, `functions/payloadValidation.js`, `src/lib/firebaseClient.js`, `src/lib/llmAdapter.js`
- Route and result behavior: `src/App.jsx`, `src/pages/ResultsPage.jsx`
- Supporting UI and documentation: `src/components/AuthPanel.jsx`, `src/pages/HomePage.jsx`, `src/pages/ProfileIntake.jsx`, `src/pages/DataNotice.jsx`, `src/styles.css`, `README.md`
- Tests and browser verification: `src/App.test.js`, `src/lib/onboarding.test.js`, related storage and payload tests, `scripts/smoke-test.mjs`
- Review artifacts: `docs/screenshots/progressive-onboarding-desktop.png`, `docs/screenshots/progressive-onboarding-mobile.png`

### Merged resume evidence limit fix

- Shared profile array limits: `functions/workFitProfileLimits.json`
- Functions schema and save validation: `functions/payloadValidation.js`
- Browser-side draft generation and deduplication: `src/lib/profileScoring.js`
- Resume replacement regression coverage: `src/lib/profileScoring.test.js`
- Patched build-tool transitive dependencies required by the current audit gate: `package-lock.json`

## Verification

### Dependency audit PR #20

The October 20 checks below describe PR #20 at that time. On October 25, GitHub's withdrawal of the Braces advisory was confirmed, and PR #21 began removing the now-unused exception and expiry guard.

- On 2026-10-20, the canonical verifier passed lint, 14 test files / 44 tests, and build. Browser smoke, Firestore emulator smoke, public secret scan, and the focused Firebase ignore watcher regression also passed.
- Root `npm run audit:ci` passed with the Braces advisory still reported; Functions `npm audit --prefix functions --audit-level=high` found zero vulnerabilities. A temporary installed dependency tree containing unrelated high and critical advisories failed audit-ci, as did an expired config applied to the actual root Braces path. An actual Firebase Tools 15.34.0 production dependency tree was rejected by the lockfile policy check.
- Clean `npm ci` and `npm ci --prefix functions` installs passed. Local verification used Node 24.13.1 / npm 11.8.0; Functions install printed its declared Node 22 engine warning.
- Direct root `npm audit --audit-level=high` still exits nonzero for three propagated reports of the one Braces advisory. This is an explicit time-limited acceptance in CI, not a zero-vulnerability result.
- Independent review of PR #20 head `115f6f9` reproduced that audit-ci 7.1.0 accepts the allowed path if Braces is reported as critical. A raw-report precheck now rejects any critical finding before audit-ci runs. Replaying the review's captured npm report with only Braces reclassified to critical failed the new guard; lint, 14 files / 46 tests, build, smoke, secret scan, watcher regression, and the unfiltered Functions audit passed after the fix.

### Resume-first PR #1

- PR #1 merged as `6e6fe17` and deployed to Firebase Hosting and Functions on 2026-08-02.
- The post-merge GitHub Actions Verify run `30771643975` passed for `6e6fe17`.
- Canonical verifier passed: lint, 6 test files with 21 tests, and production build.
- Browser smoke test, public secret scan, predeploy secret scan, and root and Functions audits passed.
- Functions syntax validation passed.
- Regression coverage verifies that retained project evidence redacts email, phone, complete mailing address, and URL values; rejects files larger than 5 MB; rejects a single weak overlapping evidence phrase; and preserves resume and questionnaire evidence as separate validated inputs.
- Browser smoke coverage verifies that an existing saved-profile user can open the resume replacement flow.
- Live Hosting returned the deployed `index-B9wAz1-Q.js` build. Browser verification passed for home, new resume-first profile creation, saved-profile review, and resume replacement with no console or page errors.
- All seven callable Functions report Node.js 22 in `us-central1`; an unauthenticated `evaluateJob` request returned `401 UNAUTHENTICATED` before model invocation.

### Merged dependency-security work

- Root and Functions `npm audit` report zero vulnerabilities.
- Post-merge GitHub Actions Verify run `30180903783` passed for `43c12d0`, including both enforced audit steps.

### Active progressive-onboarding work

- `npm.cmd run lint` passed.
- `npm.cmd run test` passed: 7 files and 22 tests.
- `npm.cmd run build` passed.
- `npm.cmd run smoke` passed, including evaluator and Results scroll/focus restoration.
- Desktop and 390 x 844 mobile signed-out walkthrough screenshots were reviewed.
- `npm.cmd audit` reports zero vulnerabilities after patching affected transitive dependencies.

These results apply to the current local progressive-onboarding worktree. They are not evidence that an unmerged branch is deployed or production-ready.

### Merged resume evidence limit fix

- Reproduced the reported failure: ten resume projects seeded into both questions 4 and 5 produced 20 `strongest_evidence` items, while Functions validation permits 10.
- The focused regression passes and confirms the generated draft deduplicates to 10 items and passes `normalizeWorkFitProfile`.
- External review found that a simple combined cap could let a long question 4 answer crowd out all question 5 project evidence. The revised selector deduplicates each source and interleaves them, with regression coverage for distinct work and project lists.
- Clean root and Functions installs passed.
- Canonical verifier passed after the review fix: lint, 6 test files with 23 tests, and production build.
- Browser smoke, public secret scan, predeploy secret scan, and root and Functions audits passed. Both audits report zero vulnerabilities.
- The root lockfile moved `brace-expansion` from 5.0.8 to 5.0.9 and `nanoid` from 3.3.16 to 3.3.18 after new high-severity advisories caused the required audit gate to fail.
- External AI review approved commit `df9bec8` with no blocking findings. PR #7 merged as `807cec7`, and its pull-request Verify workflow passed.
- Firebase deployed Hosting and all seven Node.js 22 callable Functions from `0da6397`. Live Hosting and the `/profile` route returned 200, the served `assets/index-w0cIDkPs.js` matched the verified build, browser checks found no console or page errors, and unauthenticated `generateProfile` returned 401.

## Next task

1. Review and merge PR #12, deploy Functions, then retest signed-in profile updates with and without resume evidence and confirm cloud reload.
2. Create and review a protected GitHub Actions production deployment workflow using short-lived Google Cloud authentication.
3. Rebase the progressive-onboarding branch onto the latest `main` now that PR #1 and PR #7 have merged.
4. Complete the progressive-onboarding canonical verifier, predeploy secret scan, and signed-in browser walkthrough status.
5. Review the final progressive diff and resolve any conflicts with merged resume-first onboarding.
6. Commit and push the remaining progressive-onboarding changes, then open or retarget its draft PR against `main`.
7. Configure branch protection to require the `Lint, test, build, smoke, and scan` check after confirming the desired merge policy.
8. After branch or deployment changes, update this same handoff with the new active work and verified status.

## Risks or blockers

- PR #12's Firestore REST smoke check passed in GitHub Actions. Local execution remains blocked because the Windows Java installation requires administrator approval; no production credentials or deployment are needed for the CI check.
- The progressive branch was stacked on PR #1 before it merged and now needs a clean rebase or merge-base review against `main` before opening or retargeting its PR.
- A real signed-in local browser walkthrough has not yet been completed because it requires an authenticated Firebase session and may invoke the paid Gemini path.
- The final canonical verifier, secret scan, and remote conflict review for progressive onboarding remain pending.
- The resume evidence limit fix is merged, deployed, and verified at the public and unauthenticated boundaries, but still requires a signed-in production resume-replacement retest before the live issue is considered resolved.
- ChatGPT Work and Codex use separate filesystems. This handoff crosses that boundary only after its branch is committed and pushed to GitHub, and Work must open the same branch.
