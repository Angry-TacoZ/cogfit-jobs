# Dependency audit status

## Current PR #46 audit snapshot (captured 2026-12-05, refreshed 2026-12-26)

Root tooling resolves Firebase Tools 15.34.1 and optional node-gyp 13.2.0. Both candidate lockfiles resolve `cross-spawn` 7.1.2, `websocket-driver` 0.8.3, and `ws` 8.23.1 within their parents' declared ranges. The root lockfile resolves `tar` 8.0.2 through an override and `vite` 7.3.8.

The candidate audits reported zero high or critical findings, 21 moderate root entries, and seven moderate Functions entries. The [advisory evidence](evaluations/dependabot-high-critical-2026-12-05.json) records all 42 high and critical alerts returned by GitHub for the default branch at refresh (39 captured on 2026-12-05 plus two tar alerts and one vite critical created later in December). Every resolved candidate copy fell outside the relevant vulnerable ranges. The alerts remain subject to GitHub's default-branch reassessment after a merge. These audit results describe the candidate lockfiles. Production dependencies were outside this verification.

### Tar compatibility and merge blocker

The override was proposed because Firebase Tools 15.34.1 requires `tar ^7.5.21`, and the captured advisory ranges still include the published 7.x versions available under that constraint. Registry checks on 2026-12-26 found that Firebase Tools 15.38.1, the latest 15.x, still requires tar `^7.5.21`; only the 16.0.1 major moves to `tar ^8.1.2`, and this PR does not take that major. Node-gyp reached the same boundary from the other side: 13.1.0 required `tar ^7.5.7` and passed a writable extractor that tar 8 rejects, but 13.2.0, published 2026-12-09, requires `tar ^8.0.2` and passes an explicit input iterator (the upstream [node-gyp tar 8 migration](https://github.com/nodejs/node-gyp/pull/3396), now published). The root lockfile resolves node-gyp 13.2.0 within re2's `^13.0.2` range, so the override now serves Firebase Tools 15.x only.

| Installed call path | Compatibility evidence |
| --- | --- |
| Firebase Functions Gen 2 source packaging in `prepareFunctionsUpload.js` | Uses `archiver("zip")`. The local test asserts the exact archive entries, excludes dependencies, Git metadata, debug logs, local fixtures, and stale runtime config, and extracts the expected bytes. Firebase's separate Cloud Run source-packaging branch also uses `archiver`. |
| Firebase App Hosting build packaging in `apphosting/util.js` | Uses the file-based, promise-returning `tar.create({ file, gzip, cwd, portable }, files)`. Tar 8.0.2 exports that API. The fixture passed creation and extraction, including debug-log exclusion. |
| node-gyp local header archive in `lib/install.js` | Uses `tar.extract({ file, strip, filter, onwarn, cwd })`. Tar 8.0.2 supports those options. The real CLI extracted only the fixture's headers and gyp files. |
| node-gyp downloaded headers in `lib/install.js` | Node-gyp 13.1.0 passed `tar.extract({ strip, filter, onwarn, cwd })` as a writable stream to `pipeline`, which tar 8 rejects with `extract needs input or file`. Node-gyp 13.2.0 passes `input: source.iterator({ destroyOnReturn: false })`, which tar 8.0.2 accepts. The real CLI passed the loopback download-stream fixture locally on Node 24.13.1 with node-gyp 13.2.0 installed. The CI archive job must pass on Node 22 and 24 before merge. |

The [archive compatibility check](../scripts/tar-compatibility-check.mjs) runs on Node 22 and 24 in CI. It uses synthetic ZIP and tar fixtures, a loopback fixture server, and a temporary node-gyp cache. All four paths pass with node-gyp 13.2.0. The streaming failure blocked merge in December because native dependency installation can fall back to downloading headers when a prebuilt binary is unavailable; that path is now covered by the loopback download-stream test. Native compilation itself, external header downloads, and cloud uploads remain outside the check, so a green archive job proves the tar call shapes, not an end-to-end native build. [Tar 8 migration guide](https://www.npmjs.com/package/tar#migration-from-version-7)

Remove the override when the root install resolves an audited, patched tar version within both parents' declared ranges. Re-run both audits and the two-runtime archive job after removing it. Before merging any solution that retains the override, require a compatible published node-gyp version or a separately reviewed alternative, and require the archive job to pass.

## Historical snapshots

### Audit snapshot on 2026-11-12

Against the main-branch lockfiles, `npm audit --package-lock-only` reported 20 moderate package findings in the root dependency tree and no high or critical findings. The Functions lockfile reported one low and one moderate package finding, with no high or critical findings. Counts can include packages affected through dependency chains and can change as advisories or lockfiles change. Run the audits again for current results.

The review below records the state on 2026-10-25. Its vulnerability counts and fixed or unresolved labels are historical, not a current security assessment.

### Braces advisory review on 2026-10-25

- GitHub withdrew [GHSA-vfj7-8cjw-p6xm / CVE-2026-93687](https://github.com/advisories/GHSA-vfj7-8cjw-p6xm) on 2026-10-23, stating the issue was not practically exploitable. The original claim was high-severity stack exhaustion from deeply nested patterns in `braces@3.0.3`.
- `braces@3.0.3` remained in the root development-only dependency path `firebase-tools@15.34.0 -> chokidar@3.6.0 -> braces@3.0.3`. It was not in the Functions dependency tree. At that time, the raw root audit reported five moderate findings and zero high or critical findings; `audit-ci` passed and warned that the old exception was unused.
- The former advisory allowlist and its exact-path/expiry checker have been removed. `audit-ci.json` retains `high: true` with no allowlist, so high and critical findings fail through the normal audit-ci threshold. There is no November 7 expiry that can stop CI for this withdrawn advisory.

### Other findings reviewed on 2026-10-25

- **Vite (high, fixed):** versions through 7.3.6 exposed a Windows-only command-injection path in local `launch-editor` middleware if an attacker controlled its file argument. Vite 7.3.7 fixes it. Vite builds the browser application; Firebase Hosting serves `dist`, and inspection found no editor middleware in those static assets. There is no evidence the public site was exposed. See [GHSA-587h-7wmj-h5pm](https://github.com/advisories/GHSA-587h-7wmj-h5pm).
- **body-parser (high, fixed):** a crafted compressed request with trailing bytes could trigger an uncaught error and crash a Node process. The affected copy was in the Functions runtime dependency tree (`firebase-functions -> express -> body-parser`) as well as Firebase tooling. Lockfiles now resolve 1.20.9 and 2.4.0. See [GHSA-27r3-jxmh-p828](https://github.com/expressjs/body-parser/security/advisories/GHSA-27r3-jxmh-p828).
- **undici (high, fixed):** reported issues included process crashes from malformed responses with excessive content encodings and loss of a caller-supplied TLS identity check. The affected copy is used by Firebase CLI development tooling, not deployed Functions. The lockfile now resolves 6.29.1, which patches the reported 6.x findings. See [GHSA-xjj6-f33q-929c](https://github.com/nodejs/undici/security/advisories/GHSA-xjj6-f33q-929c) and [GHSA-2m5v-pch6-74hx](https://github.com/nodejs/undici/security/advisories/GHSA-2m5v-pch6-74hx).
- **zod (high, fixed):** an oversized array could make validation accumulate excessive error objects and exhaust memory. The affected copy is in development tooling; it now resolves to 4.6.7. See [GHSA-mrhx-c7xc-m3w5](https://github.com/advisories/GHSA-mrhx-c7xc-m3w5).
- **Vitest-related findings (moderate, fixed):** the findings were in the test runner's mocker packages, used only for development tests. Updating Vitest to 4.1.12 clears them from the audit.
- **OpenTelemetry Core (moderate, unresolved):** parsing an oversized inbound W3C Baggage header can allocate memory in proportion to the header size. Node's normal HTTP header limit bounds the usual exposure; the concern is higher for transports without such limits. This copy is reached through Firebase CLI development tooling and Pub/Sub, not the deployed Functions tree. See [GHSA-8988-4f7v-96qf](https://github.com/advisories/GHSA-8988-4f7v-96qf).
- **uuid (moderate, unresolved):** UUID v3/v5/v6 calls with a caller-provided output buffer and invalid size/offset can partially write without throwing. This copy is reached through Firebase CLI development tooling and Gaxios; the affected call path has not been shown to be reachable in the deployed application. See [GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq).

On October 25, the root audit's five remaining package entries were associated with the two moderate findings in the Firebase Tools 15.34.0 development tooling tree. The Functions audit reported zero vulnerabilities on that date. The project retained Firebase Tools 15.34.0 at the time because npm's proposed automatic fix would have downgraded the CLI to 14.23.0.

## Verification

`npm run audit:ci` runs IBM `audit-ci` 7.1.0 using `audit-ci.json`. Its high threshold remains enabled with no exception list. `npm audit --prefix functions --audit-level=high` remains unfiltered. A passing threshold permits low and moderate findings. Use the dated snapshot and rerun both commands for current results.

Sources: [audit-ci documentation](https://github.com/IBM/audit-ci), [Firebase Tools 15.34.0 manifest](https://github.com/firebase/firebase-tools/blob/v15.34.0/package.json), [Functions emulator watcher](https://github.com/firebase/firebase-tools/blob/v15.34.0/src/emulator/functionsEmulator.ts), [Chokidar upgrade notes](https://github.com/paulmillr/chokidar#upgrading).
