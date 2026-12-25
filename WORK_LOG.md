# Work log

## 2026-12-22 — Add default KREI work rules

- Added the user's 11 baseline work rules and the deployment batching policy to `AGENTS.md`.
- Preserved the existing repository guidance and added a document-edit safeguard: review the diff after section edits to confirm prior content remains.
- Mistake and correction: an initial edit replaced more of the deployment section than intended. Restored the original bullets and reviewed the resulting section before continuing.
- Removed the redundant backfill workflow draft after checking that the repository already has a range-based historical backfill workflow.
- Verification: fetched and reviewed the updated `AGENTS.md` on the feature branch. No application code, production deployment, or workflow run was changed or started.
- Review: [PR #118](https://github.com/kreinstitute/kreinstitute.github.io/pull/118) (open, not merged).

## 2026-12-22 — Move historical CSV archive to GitHub Releases

- Replaced the journal archive listing with static JSON indexes and direct public Release asset downloads.
- Added a verified gzip uploader that publishes CSV, summary and manifest assets, checks GitHub SHA-256 digests, and refuses to overwrite different existing data.
- Updated monthly and backfill workflows to use GitHub Releases without R2 credentials. No historical workflow was dispatched and no production deployment was started.
- Verification: source changes staged for PR review. Local Python execution is unavailable in this environment because the macOS Python stub requires Xcode Command Line Tools; workflow CI must validate syntax and behavior.
- Cost note: repository is public; GitHub documents public Release assets as free, with up to 1,000 assets per release and each asset under 2 GiB. Standard GitHub-hosted Actions usage is free for public repositories.

## 2026-12-25 — 청약 인사이트 상세 메뉴 순서 조정

- 핵심정보 요약 번호를 `1.`로 바꾸고 상세 항목 번호를 2~6으로 이어지게 조정했습니다.
- 원문 PDF 자동 확보·분석 패널을 공고 상세정보와 PDF 분석 결과 영역 뒤, 상세 화면 맨 아래로 이동했습니다.
- 검증: 변경 대상 문자열과 DOM 추가 위치를 확인했습니다. 이 변경은 브랜치에서 검토 중이며 아직 배포하지 않았습니다.
