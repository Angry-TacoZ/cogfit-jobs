// Ashby boards eligible for deterministic job discovery.
//
// The Ashby posting API is an anonymous public GET endpoint:
//   https://api.ashbyhq.com/posting-api/job-board/{JOB_BOARD_NAME}
// It needs no API key, so nothing secret belongs in this file. The fetch
// always happens server-side (see ashbyFetcher.js), never from the browser.
//
// To add a board, append one entry:
//   { companyName: 'Example Co', companyIdentifier: 'ExampleCo' }
// where companyIdentifier is the job-board path segment for that company.
// Boards on a custom domain add sourceHost, for example:
//   { companyName: 'Example Co', companyIdentifier: 'ExampleCo', sourceHost: 'careers.example.com' }
// Listings whose source URL is not on the board host are skipped.
// The list is capped at MAX_ASHBY_BOARDS boards per request (enforced in
// ashbyFetcher.js) to bound outbound requests and response size.
const MAX_ASHBY_BOARDS = 5;

const ASHBY_BOARDS = Object.freeze([
  Object.freeze({ companyName: 'Ashby', companyIdentifier: 'Ashby' })
]);

function cappedBoards(boards = ASHBY_BOARDS) {
  const list = Array.isArray(boards) ? boards : ASHBY_BOARDS;
  return list.slice(0, MAX_ASHBY_BOARDS);
}

module.exports = { ASHBY_BOARDS, MAX_ASHBY_BOARDS, cappedBoards };
