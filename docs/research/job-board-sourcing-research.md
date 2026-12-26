# Job board sourcing research

Date: 2026-12-26. Status: research only. No code changed by this document.

## 1. The question

After PR #52 shipped Ashby matching, the first live Matches run returned only
jobs from Ashby itself (the company). The question: can CogFit pull jobs from
all companies that use Ashby, or only from companies we name? And what do
existing open-source projects in this space offer us?

Short answer: Ashby has no global job feed and no public directory of company
boards. Every pull needs a company board name (its "slug": the last part of
`jobs.ashbyhq.com/<slug>`). Listing companies is therefore our job. Downloading
their boards and ranking fairly is buildable, in stages.

## 2. How Ashby sourcing actually works (verified facts)

- Public per-board endpoint, no API key:
  `GET https://api.ashbyhq.com/posting-api/job-board/<slug>`
- Adding `?includeCompensation=true` returns structured salary
  (`compensation.summaryComponents[]` with min/max value, `currencyCode`,
  and interval).
- Listings carry `isListed`; unlisted entries must be filtered out.
- Board source/apply URLs must stay pinned to the board host. Custom-domain
  boards need an explicit `sourceHost` in config. Our fetcher already enforces
  this.
- There is no endpoint listing all boards or all companies. Slug discovery is
  search-and-verify work (see section 5.5).

Terminology used below: a **slug** is the company board name. **Pull-on-demand**
means boards are downloaded at the moment a user opens Matches. A **pool**
means jobs downloaded on a schedule into storage, then searched from storage.

## 3. What CogFit does today (as of 2026-12-26)

- `functions/jobDiscovery/companyConfig.js` lists exactly one board: Ashby
  itself. `MAX_ASHBY_BOARDS = 5` caps boards per pull (our own safety setting,
  not an Ashby rule).
- `findMatchingJobs` (PR #52) pulls configured boards server-side on demand,
  behind a 5-minute in-memory board cache and a per-user rate limit. Single
  instance; the cache and limiter are per-process by design for the MVP.
- The deterministic matcher ranks by workstyle/cognitive signals from the
  user profile first (max 55 positive workstyle points), resume keywords as a
  tiebreaker capped at 6 points. Internal points are stripped before the
  response. Suggestions carry reasons and cautions, never a score.
- Nothing is stored persistently. Board payloads are cached in memory for
  5 minutes on a warm instance; ranking re-runs on every call and results
  are discarded after the response.
- Greenhouse and Lever translator adapters exist in `jobDiscovery/` but have
  no fetcher wired. Only Ashby is connected.

## 4. Candidate company lists supplied by James (2026-12-26)

Two CSVs, same columns: `company, careers_page, website, main_country,
open_jobs, ats`. Inspected counts:

| File | Rows | Slug extraction | Notes |
| --- | --- | --- | --- |
| `companies-using-ashby.csv` | 3,455 | 3,455 clean `jobs.ashbyhq.com/<slug>`, no duplicates | All rows Ashby |
| `companies-using-lever.csv` | 1,696 | 1,629 on `jobs.lever.co`, 67 on `jobs.eu.lever.co` | EU boards need EU host handling (`api.eu.lever.co`) |

Combined candidate pool: 5,151 boards. Caveats:

- These are snapshots made by somebody else's pipeline (search discovery plus
  enrichment counts). Slugs die and move. `open_jobs` counts are stale.
- Top rows by volume skew to aggregators and giant retail boards (for example
  a 1,542-job board first in the Ashby file, 4,645 jobs at one clothing
  retailer first in the Lever file). "Largest first" is a poor selection rule.
- Nothing ships from these files without our own live verification: call each
  board's API, confirm jobs return, record fresh counts.
- The CSV files themselves are not committed to this repo. They are working
  inputs supplied on 2026-12-26 and held outside git pending the verification
  pass in section 7.

## 5. External projects assessed

Access dates: 2026-12-26. Licence and status were read in each repository.

### 5.1 ats-jobs library and the whatrunsindia.com site

- Library: `ats-jobs` on npm/GitHub (`rishilahoti/ats-jobs`), MIT licence,
  Node.js 20 or newer. `getJobs(provider, slug)` fetches public listings from
  11 board systems (Ashby, Greenhouse, Lever, Workday, Workable, Recruitee,
  Teamtailor, Pinpoint, SmartRecruiters, Keka, Rippling) in one normalised
  shape, including compensation fields where the board provides them. A
  `detect(url)` helper converts a careers-page URL into provider plus slug.
- The repository contains no company or slug data (verified by file listing).
  The library solves downloading, not naming companies.
- The site (jobs.whatrunsindia.com) is the library author's running product:
  939,251 jobs from 24,247 companies. Mechanism, confirmed on its pages:
  a private registry of provider-plus-slug pairs, re-downloaded on a schedule
  by their servers, stored with first-seen dates, served as a feed. Visitors
  can add a company by URL; the system validates, scrapes, then polls it
  automatically thereafter. "Companies" at the top of its insights table
  include staffing agencies whose one board carries many employers' jobs.
- Verdict for CogFit: the library is the leading candidate if we expand beyond
  Ashby or want salary fields, because it matches our Node stack and replaces
  eleven hand-written downloaders with one. Adoption still needs our audit
  gates and a panel pass, and the company list remains ours to build. Our
  existing Ashby fetcher already covers the Ashby-only case. The site itself
  is proof the registry-plus-schedule-plus-pool pattern works at scale.

### 5.2 elliottdehn/open-jobs (shut down)

- Crawled 65,000 company career sites daily across 36 board systems,
  3.1 million postings, LLM-extracted fields plus embeddings. First-seen
  clock graded listings fresh, stale, re-stamped, or ghost.
- Shut down 2026-10-10. Reason stated in the repo: running costs exceeded
  what a free project with no income could carry. Last snapshot built
  2026-10-05, still downloadable under CC0 (about 13 GB per-system files,
  31 GB single archive). Code is Cloudflare/Python, roughly 11,000 lines.
- Verdict for CogFit: not a live source (snapshot jobs are stale). Two uses:
  reference architecture for a scheduled pool, and a measured cost warning.
  Daily crawling at 65,000-site scale killed a working product. Our pool, if
  built, starts at hundreds of boards on a daily pull. Extracting their
  snapshot as a registry seed is possible but poor value next to James's
  CSVs (5,151 candidates already) and a 13 GB download.

### 5.3 Mersetti/ats-job-board-apis (documentation only)

- Repository: licence plus one 177-line README. No code, no company data.
  Single upload 2026-10-14, one star. The author sells a paid Apify service
  wrapping the same endpoints; treat the page as a reference card attached
  to marketing. Claims were verified by the author in October 2026 and must
  be re-verified by us before any use.
- Useful nuggets if multi-provider work starts: the 11-provider endpoint
  table; Lever EU host `api.eu.lever.co`; Ashby `includeCompensation=true`
  and `isListed` filtering; Workday is POST-only with page size 20 and
  human-text dates; SmartRecruiters and Rippling need a second download per
  job for descriptions; Greenhouse content is double-encoded HTML;
  SmartRecruiters slugs are case-sensitive and not always the brand name;
  HTML patterns for detecting which system sits behind a careers page.
- Verdict: bookmark as a cheat sheet only. Build nothing from it.

### 5.4 rishilahoti/ashby-job-scraper (full site source)

- Complete source of the whatrunsindia site (crawler, store, web), pushed
  2026-12-25. Licence: MIT plus Commons Clause v1.0. Commons Clause forbids
  selling the software or providing it as a hosted service. CogFit is a
  hosted service, so copying this code is not permitted. Reading it for
  design lessons is fine.
- The hosted site's 24,000-company list is not in the repo. Its
  `src/sources/registry.json` seed holds 146 entries (135 Ashby, 5 Lever,
  6 Greenhouse). Cross-check result: 41 of the 135 Ashby slugs do not appear
  in James's Ashby CSV (including Deel, Cursor, Figma, Shopify). Slugs are
  facts; independently verified live by us, they can join the candidate pool.
- Verdict: reference implementation for Stage B behaviour (our own clean
  implementation, panel-reviewed). Mine the 41 extra slugs as candidates.
  Copy no code.

### 5.5 AkshatBhat/find-companies-using-ashby-job-boards (list discovery)

- Python tool, MIT licence, single upload 2026-03-12. Finds Ashby companies
  by web search (DuckDuckGo, Brave, Yahoo) for `jobs.ashbyhq.com` mentions,
  scans seed careers pages for Ashby embed markers, verifies slugs
  (HTTP 200 plus a heuristic score), exports verified slug CSVs. SQLite
  state, resume support, built-in rate limiting and backoff.
- No dataset ships with it (tiny example file only). Its verification is
  weaker than an API job-count check. James's CSVs follow this method plus
  an enrichment step (website, country, open-job counts) that this repo's
  small enrichment module does not produce.
- Verdict: provenance for how such lists are made, and an optional refresh
  tool if we ever need candidates beyond the current files. Not needed now.

### 5.6 omkarcloud/ashby-scraper (Python service wrapper)

- Python API service (MIT) around Ashby endpoints, including less documented
  internal endpoints. Extras over our fetcher: parsed compensation tiers
  (base, equity, bonus per tier), application-form fields, company logo and
  team tree, multi-board search up to 20 boards, board resolve from company
  name or website. Hosted playground is a marketing funnel (1,000 free calls
  a month, self-host for unlimited). One star, pushed 2026-12-26.
- Verdict: do not adopt. It is a separate Python service we would have to
  host and secure beside Firebase functions, for data our fetcher already
  retrieves. Application-form data is out of scope (Matches links out to
  apply). Two concepts are worth keeping: the salary-tier shape to design
  around if pay display is ever added, and name-to-slug resolve as a
  registry-building helper (the section 7 verification probe does this job
  with counts).

## 6. Architecture options for CogFit

Boundary note: `AGENTS.md` still carries an MVP rule against scraping and
job-board integrations. PR #52 already crossed it for configured Ashby boards
with James's approval. Stage A and Stage B expand that integration, so each
needs his explicit approval. This section is options analysis, not an accepted
roadmap.

### Stage A: curated subset, pull-on-demand (small PR)

- Live-verify a subset of boards (tens, not thousands) from the candidate
  pool. Write verified entries into `companyConfig.js`. Raise
  `MAX_ASHBY_BOARDS` to fit, with fetcher timeouts and the 30-second function
  limit in mind. Wire the Lever fetcher if Lever boards are included
  (translator already exists).
- Fixes "only Ashby-the-company" quickly. No storage, no schedule. Download
  bytes and request count grow with board count (fetches run in parallel,
  each with its own timeout), softened by the existing 5-minute cache.

### Stage B: registry plus scheduled pool (larger PR, needs design note first)

Components:

1. **Registry collection** (Firestore): provider, slug, company name, country,
   host pin. Seeded from verified candidates. Grows without code deploys.
2. **Scheduled puller**: Cloud Scheduler triggers a function on a cadence
   (daily to start). It downloads registered boards, normalises via existing
   adapters, stores jobs in a pool collection with first-seen and last-seen
   timestamps, and marks vanished jobs closed.
3. **Matching over the pool**: `findMatchingJobs` reads stored jobs instead of
   downloading boards in the request path. Same matcher, same response shape.
4. **Access rules**: clients never read registry or pool directly. Server
   functions only (Admin SDK). Firestore rules deny client access to both
   collections. The pool holds public job ads, not user data, so the
   `/users/{uid}` scoping rule for user data is untouched.

Costs and risks, stated plainly:

- **Download volume.** The full candidate pool is 5,192 boards (5,151 from
  the CSVs plus 41 from section 5.4). Even at an illustrative 50 KB average
  payload, one full cycle is roughly 250 MB of downloads. Daily is
  manageable; hourly is a real bill. Start with hundreds of boards, measure,
  then grow. The open-jobs shutdown (section 5.2) is the cautionary tale at
  65,000-site scale.
- **Staleness.** Pool jobs age until the next pull. A card can point at a
  just-closed posting. The apply link remains the source of truth.
- **Read cost per tap.** Running the text matcher over thousands of stored
  descriptions inside a 30-second, 256 MiB function is heavy. Mitigation:
  stamp each job with its matched signal flags at ingest time, so ranking
  reads small flags plus stored reason phrases instead of full text.
- **Storage growth.** The existing adapters allow descriptions up to 200,000
  characters. The 12,000 cap applies only to the matcher suggestion copy and
  the `evaluateJob` input. At pool scale the 200,000 bound is too loose, so
  truncating at ingest is a design choice Stage B must make explicitly.
  Needs a retention rule for closed jobs either way.

## 7. Recommended next steps

1. **Verification pass (no site change).** Probe all candidate slugs live:
   3,455 Ashby, 1,696 Lever (EU host for the 67), plus the 41 extra Ashby
   slugs from section 5.4. Record alive/dead and fresh job counts. Read-only
   GETs in small batches from a local script. Run with an identifying user
   agent and modest concurrency, and stop if a board pushes back.
2. **Subset decision (James).** Pick selection criteria: volume, country,
   remote-friendliness, or mission fit. Recommendation: bring James a
   proposed starter set of about 25 to 50 boards with a reason per pick for
   approval before coding.
3. **Stage A PR.** Config entries, cap raise, Lever fetcher wiring if Lever
   boards are included, tests, panel review, then merge and deploy on
   James's explicit approval.
4. **Stage B design note.** Draft before any code: registry schema, schedule
   cadence, pool schema, signal-at-ingest design, rules, retention, cost
   estimate at starter scale.

## 8. Open decisions

- Subset criteria and starter size (James).
- Board cap raise value, and whether Lever ships in Stage A or waits.
- Whether to adopt the `ats-jobs` library for fetching, or keep our own
  fetchers per provider. The library also affects whether salary fields
  become available for display.
- Whether Matches ever shows salary. Ashby can provide it with
  `includeCompensation=true`; showing it is a product decision, and partial
  coverage (some boards publish pay, many do not) must be presented honestly.
- Stage B cadence and starter board count, with a cost ceiling.
- Whether to buy aggregator coverage instead of building Stage B. Deferred
  on 2026-12-26 for budget reasons; see section 9.4 for the evaluation
  checklist.

## 9. Approaches considered and set aside (2026-12-26)

James's decision on 2026-12-26: hold off on expanding job sourcing for now.
This section records three approaches that were considered and set aside, plus
the paid option, so future work does not re-litigate settled reasoning. The
API-first design in sections 2, 3, and 6 stands.

### 9.1 Headless browser scraping

A headless browser is a real browser (Chrome) running without a visible
window, driven by code to load pages, run JavaScript, and extract content
from the rendered page.

Verdict: not for Ashby pulls. Our fetcher already downloads one structured
file per board. A browser would load the rendered careers page and scrape
text out of the display: same data, slower (a full browser per download),
heavier (our functions allow 256 MiB memory and 30 to 60 seconds, which a
browser barely loads within), and fragile (a page redesign silently breaks
the extractor, while the API shape is stable). Scraping rendered copies of
boards we can read by API also trades a published machine-readable interface
for display-copying, for zero extra data.

Legitimate niches, both offline and occasional: slug discovery on
JavaScript-heavy careers pages whose ATS embed traces only appear after
rendering, and companies that post only on their own websites with no board
system API. The second niche is the expensive world the shut-down open-jobs
project lived in (section 5.2). Any scraping still needs an identifying
client, low request rates, respect for robots directives, and the reminder
that full ad text remains the employer's content.

### 9.2 Per-profile web search API

A web search API is a paid search service: send a query, receive page titles,
addresses, and snippets. It does not return structured full job ads. The
proposed flow was: build queries from each user profile, search, fetch each
resulting posting page, then match over the fetched text. Search replaces
only the finding step. Fetching arbitrary posting pages brings back every
scraping fragility from section 9.1.

Problems: result quality (aggregator dumps, stale postings, duplicates across
sites, pages that merely mention keywords); non-determinism (search rankings
shift by time and place, breaking the same-profile-same-shortlist promise
with auditable reasons); cost (paid per query, multiplied per user and per
Matches visit) and privacy (profile-derived queries leave for a vendor, so
queries would have to be generic templates, never raw profile text); provider
terms on storing and republishing results vary and must be checked before
any pool is built on them.

Good use, if ever: offline scheduled discovery. Run broad sector searches,
harvest `jobs.ashbyhq.com/<slug>` addresses from results, verify slugs, add
them to a registry (the section 5.5 method). Search as a slug farm, never as
the live matching source. Any trial should first run offline: same profile,
search results versus board pull, measured for relevance, duplicates, and
dead links.

### 9.3 Computer-use AI agents

A computer-use agent is an AI model given control of a browser, mouse, and
keyboard. It reads screenshots and clicks through sites like a human.

Verdict: rejected for sourcing and matching. Cost and latency: dozens of
model calls and up to minutes per page, against milliseconds and no fee for
an API download, multiplied across boards and users. Non-determinism: each
run takes a different path and returns a different pile, with no reproducible
audit trail. Redundancy: the one real strength, semantic reading of pages, is
already covered better by `evaluateJob`, which reads clean ad text in one
call and returns structured scores. Safety: job ads and pages are untrusted
content, and text planted in a page can steer an agent that has control
(prompt injection with hands). Bot defenses and CAPTCHAs also break agents
unpredictably.

Legitimate niche: one-off, human-supervised exploration, such as our own QA
or a researcher inspecting an unfamiliar careers site. Not production
infrastructure, and never in the user-facing request path.

### 9.4 Paid aggregator services (deferred)

Commercial aggregators sell normalised multi-board job feeds and APIs with
scheduled refresh and new/closed monitoring. Section 5.3's paid Apify wrapping
is one small example of the pattern; job-board data vendors sell larger
versions. Buying one outsources the registry and pool problems: coverage
beyond Ashby, normalised fields (sometimes including compensation), and
support, in exchange for a recurring bill.

Deferred on 2026-12-26: James's decision is to hold off, as this is materially
easier with budget to pay for aggregation than without. No vendor is endorsed
here; no pricing was verified. Before any purchase, evaluate: price basis
(per board, per result, or per call); update cadence; field coverage including
compensation; licence rights for storage, retention limits, and redisplay to
users; provenance and terms inherited from the underlying boards; export and
exit terms; and privacy terms for any profile-derived queries sent to the
vendor (a feed pulled on a schedule sends none, which is another point in its
favour over per-user search). Any adoption still needs our security gates and
panel review. If budget appears later, this section is the re-entry point;
until then Stage A and Stage B in section 6 remain the build-it-ourselves
options, both gated on James's explicit approval.

## 10. Sources (accessed 2026-12-26)

- https://jobs.whatrunsindia.com/ and https://jobs.whatrunsindia.com/open-source
  and https://jobs.whatrunsindia.com/insights and https://jobs.whatrunsindia.com/add
- https://github.com/rishilahoti/ats-jobs (npm package `ats-jobs`, MIT)
- https://github.com/rishilahoti/ashby-job-scraper (MIT plus Commons Clause)
- https://github.com/elliottdehn/open-jobs (CC0 snapshot, shut down 2026-10-10)
- https://github.com/Mersetti/ats-job-board-apis (documentation, MIT)
- https://github.com/AkshatBhat/find-companies-using-ashby-job-boards (MIT)
- https://github.com/omkarcloud/ashby-scraper (MIT)
- Supplied datasets: `companies-using-ashby.csv` (3,455 rows),
  `companies-using-lever.csv` (1,696 rows), received 2026-12-26.
- In-repo: [DESIGN.md](../../DESIGN.md) pages/functions maps,
  [HANDOFF.md](../HANDOFF.md) PR #52 entry.
