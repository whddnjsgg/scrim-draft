# GRID Collector

The collector is a standalone Node.js project with no npm dependencies. It
uses Node 18+'s built-in `fetch`; it does not run in or modify the web app.

## Configuration and commands

Set `GRID_API_KEY` and optionally `GRID_BASE_URL` in the repository-root
`.env` file. The default base URL is `https://api.grid.gg`. Credentials are
used only by this server-side process and are never written to data files.

From the collector directory:

```powershell
npm run backfill
npm run verify
npm run reparse
npm run daily
npm test
```

Or from the repository root:

```powershell
node .\services\grid-collector\main.js --backfill
node .\services\grid-collector\main.js --verify
node .\services\grid-collector\main.js --reparse
node .\services\grid-collector\main.js --daily
node .\services\grid-collector\main.js --discover-tournaments
```

`--backfill` first queries Central Data for 2026 League of Legends tournaments
whose names match `tournaments_config.json` (LCK, LCK CL, and the configured
international events). Matching `{ id, name }` values are refreshed in
`data/processed/tournaments_2026.json`. Optional explicit IDs can also be added
to the `tournamentIds` array in that config.

`--daily` uses the same tournament and series pagination but only downloads
series scheduled within the configured recent window (three days by default).
Already processed series IDs are read from both the ignored local state file
and `data/processed/matches.json`, so scheduled GitHub runs remain incremental.
International series returning HTTP 401/403 are recorded in the ignored
`data/state/no_license_series.json`; later runs skip their file-list/download
requests and report `[Skipped - No License]`. For LCK and LCK CL, File Download
API 401/403 responses trigger a Series State GraphQL fallback that collects
completed game teams, sides, draft actions, winners, and dates. If that fallback
fails or does not return a complete draft, the series remains eligible for a
later retry. The GitHub Actions workflow restores and saves the international
no-license state file using the Actions cache.
If access is later granted, remove the local state entry; to reset the Actions
cache, increment its `grid-no-license-v1` key prefix in the workflow.
The daily workflow runs at 22:00 KST (13:00 UTC) and requires the repository
Actions secret `GRID_API_KEY`. It can also be started manually from GitHub
Actions; the `밴픽 기록` button dispatches that workflow through the authenticated
Cloudflare Pages Function using the Pages secret `GRID_SYNC_GITHUB_TOKEN`
(fine-grained repository token with Actions read/write access). GitHub Actions
concurrency and the function's active-run check prevent overlapping syncs.

The same daily run separately queries only `SCRIM` series containing the
verified GRID team IDs in `scrims_config.json` (KRX `47961`; KRX CL `4099`).
The query uses title ID `3`, omits tournament filters, and rechecks the recent
daily window so replay files uploaded after a match can be discovered. Scrim
matches are deduplicated by `(grid_series_id, game_number)` and written only to
the ignored `data/private/scrim_matches.json`; they never enter the official
`matches.json` or official stats pipeline. Incomplete/missing drafts do not
discard the game result or replay metadata. SCRIM no-license IDs and statuses
are persisted inside this same private archive, not in public Actions caches.
Live file-list checks confirmed replay IDs such as `replay-riot-game-1`, `.rofl`
filenames, and `ready` status; series still in progress can have no replay yet.

**Private archive deployment is required before enabling production SCRIM
collection.** This repository is public, so the workflow does not commit the
private archive. Configure a Cloudflare KV namespace and bind it to the Pages
project as `SCRIM_ARCHIVE`. Configure these GitHub Actions repository secrets
for publishing:

- `CLOUDFLARE_API_TOKEN` (Cloudflare API token with permission to read/write
  values in the selected KV namespace)
- `CLOUDFLARE_ACCOUNT_ID`
- `SCRIM_KV_NAMESPACE_ID`

The Pages Function `GET /api/grid/scrims` requires the existing
`scrimlab_session` authentication and reads only that KV binding. Without the
binding, the route returns 503 and the UI retains its previously displayed
records. The replay download continues to use the existing authenticated
`/api/download-replay` proxy and server-side `GRID_API_KEY`. Do not commit
`data/private/` or publish its contents through static files/artifacts.

Central Data pagination is capped at 50 rows and spaces requests by 750 ms.
HTTP 429, transient HTTP errors, and network failures are retried with
`Retry-After` or exponential backoff. Series are queried as `ESPORTS`, including
child tournaments, and future scheduled series are skipped.

## Output and incremental behavior

- Ready State JSON and GRID/Riot Events files are saved under
  `data/raw/{tournament_id}/{series_id}/`.
- Parsed completed games are merged by series/game ID into
  `data/processed/matches.json`. The workflow also publishes a key-free
  `data/processed/grid-sync-status.json` timestamp for the archive's last
  completed collection. The parser reads State JSON, JSONL, and ZIP
  entries without extracting archive paths to disk. Draft order, teams, patch,
  dates, winners, and available pick positions come from State JSON. Ready
  `.rofl` file metadata is stored per game, but the replay itself is not
  downloaded to `data/raw/` because those files can be large. File IDs and
  names are stored without GRID URLs or credentials; Events files are retained
  raw for downstream enrichment. Games collected through the Series State
  fallback have no replay metadata, so the app displays their replay control as
  unavailable.
- Only series whose State data has a winner for every game are marked complete
  in `data/state/collected_series.json`. Completed IDs are skipped on later
  backfills; files that are not ready or series without final winners remain
  eligible for a later retry.
- `--reparse` walks cached `data/raw/{tournament_id}/{series_id}/series.json`
  metadata, parses local State files, and fetches the aggregate `state-grid`
  file when available. It fetches other State files only if the aggregate does
  not contain complete game data; it never fetches Events or `.rofl` payloads.
  It rebuilds/merges `matches.json` independently of `collected_series.json`,
  so previously collected IDs can recover a missing processed output.
- Every daily collection ends by merging into `matches.json`, including runs
  with no new candidates. This preserves the processed output when collected
  series are skipped. Series cached in `data/state/no_license_series.json` after
  GRID File Download HTTP 401/403 are skipped on subsequent runs without retrying.
- International File Download HTTP 401/403 responses are treated as no-license
  skips, not transient failures; their IDs and response statuses are persisted
  separately from completed collection state. Domestic 401/403 responses use
  the GraphQL fallback described above.

Raw and state directories are git-ignored and blocked by the local static app
server. The app fetches `data/processed/matches.json` as a read-only official
match archive; if the file is absent or invalid, its existing archive remains
available. Its per-game replay link calls the authenticated
`/api/download-replay` Pages Function, which verifies that the file is ready
and streams it without buffering or exposing the GRID URL/key. Configure
`GRID_API_KEY` as a Cloudflare Pages Function secret for deployed downloads;
the root `.env` is used only by the local collector and is never included in
the browser app. The collector has no access to browser localStorage or Google
Sheets. The repository's static `start-local.ps1` preview does not run Pages
Functions, so replay downloads require the deployed Pages Function runtime.

After an initial backfill, run `npm run verify` (or
`node .\services\grid-collector\main.js --verify`) to report series/game
totals, tournament distribution, date range, incomplete BAN/PICK drafts, and
app schema issues. Verification does not need `GRID_API_KEY` and exits with a
non-zero status if it finds an empty dataset or invalid/incomplete records.
