# KREI repository guide for Codex and coding agents

## Mission
Maintain the 한국부동산투자연구회 (KREI) public research journal and apartment subscription/market-insight application. Prefer small, verifiable changes that preserve existing features and Korean-language UX.

## Repository
- GitHub repository: `kreinstitute/kreinstitute.github.io`
- Production branch: `main`
- Public site: `https://kreinstitute.github.io`
- Subscription insight app: `apps/subscription-insight/`
- Vercel project/app: `https://krei-subscription-insight.vercel.app`
- Journal and published data: `journal/`

## Architecture map
- `journal/market-data.html`: nationwide apartment sale data dashboard. Hidden from menus since 2026-12-26 (still reachable by URL).
- `journal/rent-data.html`: nationwide apartment jeonse/monthly-rent dashboard. Hidden from menus since 2026-12-26 (still reachable by URL).
- `journal/data/molit/`: lightweight public monthly sale summaries.
- `journal/data/molit-rent/`: lightweight public monthly rent summaries.
- `journal/scripts/fetch_molit_apt_trade.py`: MOLIT sale API collector.
- `journal/scripts/fetch_molit_apt_rent.py`: MOLIT rent API collector.
- `journal/scripts/parse_molit_apt_trade.py` and `parse_molit_apt_rent.py`: normalize XML and produce CSV/summary.
- `journal/scripts/archive_molit_to_github_release.py`: validate, gzip and publish a completed monthly CSV plus summary/manifest to public GitHub Releases.
- `.github/workflows/download-molit-apartment-trades.yml` and `download-molit-apartment-rent.yml`: monthly collectors and optional R2 archive upload.
- `.github/workflows/recollect-closed-month.yml`: on the 12th, collects the month before last again after its 30-day reporting deadline. The corrected copy is stored as `YYYYMM-rYYYYMMDD.csv.gz` beside the original asset, and the static index points to it.
- `journal/scripts/build_monthly_review.py` and `.github/workflows/build-monthly-review.yml`: on the 21st, compute the figures and chart definitions for the next journal issue in `journal/data/monthly-review/YYYY-MM.json`. Months without data are listed in `missing`, never estimated. Editors write and publish the issue.
- `.github/workflows/backfill-molit-apartment-history.yml`: manually dispatched historical collection; processes 3 months per run and queues the next batch only after success.
- `apps/subscription-insight/api/market-insight.js`: MOLIT sale/rent insight endpoints used by the app.
- `apps/subscription-insight/api/archive-list.js` and `archive-data.js` are legacy R2 endpoints; the journal archive pages use static indexes and direct GitHub Release asset links.
- `apps/subscription-insight/api/archive-data.js`: streams a selected archived gzip CSV.
- `apps/subscription-insight/api/admin.js`: authenticated admin status and workflow dispatch. `apps/subscription-insight/vercel.json` maps `/api/admin-status` and `/api/admin-dispatch` to it.
- Vercel Hobby allows at most 12 Serverless Functions per deployment. Count the files in `apps/subscription-insight/api/` before adding one.
- `apps/subscription-insight/admin.html` and `admin.js`: admin console.

## Data and security rules
- Never commit API keys, tokens, passwords, private user data, or production credentials.
- Never ask the user to paste a secret into a chat or commit one to Git.
- Monthly archive assets are public GitHub Releases because the repository is public. Do not put API keys, tokens, passwords, private user data, or production credentials in releases.
- MOLIT keys are separate: sale workflow uses `MOLIT_SERVICE_KEY`; rent workflow uses `MOLIT_SERVICE_KEY_RENT`.
- The rent collector must distinguish network timeouts from authentication/permission failures. A timeout alone is not evidence of an invalid key.
- Do not claim archive months exist unless the static index and corresponding GitHub Release assets have been verified.
- Do not treat historical coverage as complete without validating district-code changes and missing months.
- Keep bulk CSV/XML out of Git history. Store compressed monthly files as GitHub Release assets; keep only lightweight indexes in Git.

## Historical archive layout
- Monthly public assets use GitHub Releases `krei-molit-sale-archive` and `krei-molit-rent-archive`.
- Static indexes: `journal/data/molit/archive-index.json` and `journal/data/molit-rent/archive-index.json`.
- Each month has a gzip CSV, summary JSON and manifest JSON asset.

## Backfill operating constraints
- Backfill range starts no earlier than 2006-01 and ends at the latest completed contract month.
- One workflow execution collects at most 3 months.
- A successful collection, normalization, verification and GitHub Release upload are prerequisites for queueing the next batch.
- A failed batch must stop the chain. Diagnose and rerun the failed interval; do not skip it silently.
- Current LAWD code lists may not represent historical district boundaries. Validate coverage before claiming nationwide historical completeness.
- Check daily API quota and rate limits before large backfills. Do not increase concurrency aggressively.

## Validation
Run these from the repository root:
```bash
node --input-type=module --check < apps/subscription-insight/api/market-insight.js
for file in apps/subscription-insight/api/admin.js apps/subscription-insight/api/archive-list.js apps/subscription-insight/api/archive-data.js; do
  node --input-type=module --check < "$file"
done
node --check apps/subscription-insight/admin.js
python -m py_compile journal/scripts/archive_molit_to_github_release.py
python -m py_compile journal/scripts/fetch_molit_apt_trade.py journal/scripts/fetch_molit_apt_rent.py journal/scripts/parse_molit_apt_trade.py journal/scripts/parse_molit_apt_rent.py
```
Also inspect the GitHub Actions validation workflows and run the existing journal data pipeline tests. Use representative synthetic XML fixtures for parser changes; never use mock data as real market data.

## Git and deployment workflow
- Create a feature branch for nontrivial changes.
- Run the relevant tests and inspect the diff before opening a PR.
- Do not merge failing checks. Explain any external service failure separately from code/test failures.
- GitHub Pages build/deploy has been succeeding after the recent archive merge.
- Vercel previously failed with the external `build-rate-limit` check. Do not repeatedly trigger Vercel deployments or claim production API deployment until that limit is resolved and a successful deployment is verified.
- Adding or changing Vercel environment variables requires a new deployment before functions receive the values.
- Batch related implementation work and avoid production deployment after each small change. Deploy once a coherent set of changes is complete and has passed pre-deployment validation.
- Use local and CI checks for iteration; do not trigger repeated manual deployments to inspect small edits. Respect deployment/build quotas, and stop retrying when rate-limited until the limit clears.
- After merging, verify GitHub Actions and deployment statuses and report what is live versus only committed.

## Current operational state (2026-12-22)
- Historical R2 archive code was merged to `main` in commit `a1070a179e313a9fe09d1a27e9328437a433efb7`.
- PR #111 validation passed for app syntax, admin JS, Python uploader, offline archive smoke test and journal pipeline.
- GitHub Pages build/deploy succeeded for the merge commit.
- GitHub Release archive migration is proposed in PR #118; no archive upload or workflow run has been started.
- The first rent collection attempt for 202611 timed out at the official data.go.kr gateway after retries; this is a network timeout, not confirmed key rejection. The rent collector diagnostic was clarified in commit `0857aeb438a3a9ebd2f2f95d0a44ec586f8e1bb0`.
- The sale collection for 202611 was still running at the last check. Verify its final result before assuming it completed.
- Vercel deployment remains blocked by the external build-rate limit. Do not retry deployment until the user decides to resume it or the limit clears.

## Default work rules
These are the baseline rules for KREI work and reports.
1. Cite sources for factual information and research findings. Prefer sources that can be opened and checked.
2. Do not present unverified information as fact. Say when a claim is unverified.
3. Ask the user before deleting any existing file.
4. When work is complete, verify the result and report what was done and how it was checked.
5. Get the user's approval before sending an email.
6. Leave a brief work log for each substantial task, including the outcome, changed files, verification, and deployment status. Never include secrets.
7. If a mistake occurs, analyze its cause, add a practical prevention rule here, and note the correction in the work log.
8. Keep reports concise and write them in Korean unless the user requests another language.
9. If information is unknown, say so plainly.
10. When creating a program, check that it works in the available environment and report the actual result. Never claim a check passed unless it was run.
11. Before sending a report, check that each factual claim, number, and conclusion has a verifiable source. Use links for web sources and file paths, commits, or PRs for repository changes. If a source cannot be verified, label that item unverified.

## Working style
- Respond in Korean unless the user requests another language.
- Explain operational blockers precisely; do not overstate completion.
- Prefer secure account authorization flows and least-privilege credentials.
- Ask the user only for the one account action or approval that cannot be performed with existing authorized tools.
