# CogFit Jobs live evaluation incident report

**Production verification on December 4, 2026.** The signed-in QA run generated and saved a complete job report. Live profile generation, feedback persistence, and fresh-session retrieval remain open.

## What broke and how it was fixed

1. **The deployed frontend had no App Check site key.** The served bundle threw an error before protected functions could run. Firebase sign-in and bundled sample reports remained available, and profile generation could fall back to a locally cached profile. The Vite release build now requires the registered public site key and rejects the smoke placeholder. Smoke builds use a separate output directory. Hosting predeploy rebuilds and scans the release directory. [PR #43](https://github.com/Angry-TacoZ/cogfit-jobs/pull/43)
2. **The live evaluator ran out of Gemini output tokens.** After the Hosting release, a signed-in custom evaluation passed Auth and App Check but returned HTTP 400. Both Gemini 3.6 Flash attempts ended with `MAX_TOKENS` and incomplete JSON. At the 2,600-token cap, the two attempts used 2,495 and 2,302 thinking tokens and returned only 101 and 294 candidate tokens, respectively. The evaluator-only deployment raised the cap to 4,000 and preserved the model, retry behavior, dependency versions, and runtime controls.

## Release record

| Surface | Source | Production evidence |
| --- | --- | --- |
| Firebase Hosting | `d8d83c14de2d51a9f1401356ae931581d98e2aee` | Release `1796442144486000`, version `9c2c5c0be96ff008`. All seven served files matched the scanned build byte for byte. Manifest SHA-256 `fc478971e7950ea4c13c4a8d324c323489c5a422f454e960a2bd2f391143e2e6`. |
| Firebase Functions `evaluateJob` | Local release commit `03f33c2adca579af3fcadaa7789f90ea0c469bb8`, based on the deployed Functions source matching `e1af69e2a376846c27265ce59384ecc8056dab12` | Changed from `evaluatejob-00031-nus` to `evaluatejob-00032-juf`. Uploaded source generation `1796442507438455`. The 4,000-token change still needs to land on `main`. |

The Hosting build embedded the registered App Check site key and excluded the smoke placeholder. Both exposure scans passed. The existing Firebase browser key's missing website restrictions and broad allowlist were reviewed. Its enabled targets excluded paid model APIs, and the deployed UID-scoped Firestore rules matched the reviewed source.

## Live QA result

**Expected outcome.** A regular signed-in QA user submits a unique synthetic job ad. The evaluator returns a complete report, flags mandatory weekly travel against the QA profile's explicit no-travel constraint, and saves the result to the account.

| Check | Result |
| --- | --- |
| Auth and App Check | Both reported `VALID` in the live callable logs. |
| Job evaluation | `evaluatejob-00032-juf` returned HTTP 200 in 15.87 seconds and the browser rendered the newly generated report. |
| Constraint check | The report flagged mandatory weekly travel as a conflict with the fixture profile. |
| Cloud save | `saveEvaluation` returned HTTP 200 in 0.97 seconds with Auth and App Check valid. |

The earlier production failure used a different job ad and returned HTTP 400 in 27.73 seconds. These timings describe the observed requests. The test establishes one successful live run at 4,000 tokens, with no controlled latency or reliability comparison across inputs.

### Reproduce the QA run

1. Open the deployed application and sign in with a regular QA account whose work-fit profile rejects mandatory travel and lists software QA or browser test automation as relevant experience.
2. Paste this synthetic ad into **Evaluator**, select **Generate scored report**, and verify a new report with the expected travel conflict.

   ```text
   Job title: QA Release Verification 4000
   Company: Fictional QA Fixture
   This is a synthetic job posting for a software release test. The role investigates product regressions, automates repeatable checks in React and Playwright, triages production incidents, and writes release evidence. It is described as remote-first, but weekly travel to a regional office is mandatory and cannot be waived. Candidates must be available for scheduled stakeholder calls and occasional incident handoffs. Experience writing reproducible reports and working independently is desirable. Salary and hours are unspecified.
   ```

3. Confirm the authenticated `evaluateJob` and `saveEvaluation` calls each returned HTTP 200 on the expected revisions. The QA report stated that mandatory weekly travel violated the profile's explicit constraint.

See the [handoff checklist](../HANDOFF.md#after-an-authorized-hosting-deployment) for remaining production verification.
