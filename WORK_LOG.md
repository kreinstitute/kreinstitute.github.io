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
- 검증: 변경 대상 문자열과 DOM 추가 위치를 확인했습니다. PR #120으로 병합했고 배포 검사가 성공했습니다.

## 2026-12-25 — 청약 단지명 검색 추가

- 청약홈 공고를 불러온 뒤 현재 페이지 결과에서 단지명을 입력해 즉시 필터링할 수 있도록 검색창을 추가했습니다.
- 공고 결과 페이지 이동과 상세 조회는 기존 흐름을 유지하며, 검색 결과가 없을 때 현재 페이지 범위를 안내합니다.
- 검증: HTML 요소 ID와 JS 입력 필터·결과 안내 연결을 확인했습니다. 사용자 배포 간격 기준에 따라 이번 변경은 배포하지 않고 브랜치에 준비했습니다.

- English announcement page now has the same loaded-page name filter; status and no-match messages follow the page language.

## 2026-12-25 — 실거래 지수와 과거 아카이브 갱신

- R-ONE 매매·전세 실거래가격지수를 2026년 10월까지 다시 수집했습니다. 원인은 종료 연도를 현재 연도로 요청해 현재 연도 자료가 제외되던 것이며, 요청 범위를 다음 연도까지 포함하도록 조정했습니다.
- 2006년 1~3월 매매 CSV는 GitHub Release에 보관됐습니다. 색인 반영 때 공식 법정동 코드 파일 변경분이 미스테이징되어 실패한 점을 확인해, 코드 파일과 색인을 함께 커밋하도록 수정했습니다.
- 통합 시장표의 계약월 표기를 YYYY-MM으로 맞추고, 아카이브 선택기에 보관 기간을 표시합니다.
- 변경은 PR #122에 모아 다음 배포 묶음으로 준비 중입니다.

## 2026-12-25 — 법정동 코드 포털 장애 시 백필 중단 방지

- 백필 실행 #5(2007년 1~3월)가 data.go.kr 접속 타임아웃 4회로 코드 목록 갱신 단계에서 실패했습니다. 거래 수집 전이라 기존 자료 영향은 없었고, 재실행 후 해당 단계는 성공했습니다.
- 포털 연결이 끝내 실패할 때만 30일 이내에 받은 기존 공식 코드 목록을 형식·개수 검증 후 사용하도록 백필 워크플로를 수정했습니다. 포털 구조 변경 등 다른 오류는 그대로 실패합니다.
- 변경 파일: `journal/scripts/build_lawd_codes.py`, `journal/tests/test_build_lawd_codes.py`, `.github/workflows/backfill-molit-apartment-history.yml`.
- 검증: 로컬에 Python이 없어 PR의 CI 테스트로 확인합니다. 병합·배포는 배포 묶음 기준에 따라 보류합니다.

## 2026-12-31 — 알아두면 좋은 부동산 서비스 페이지 추가

- 잘 알려지지 않은 공공 부동산 서비스 33곳을 정리한 `/services/`를 만들고 메뉴, 첫 화면 공지, 계약 전 안내, 사이트맵에 연결했습니다.
- 변경 파일: `services/index.html`, `services/services.css`, `navigation.js`, `apps/subscription-insight/site-menu.js`, `data.js`, `guide/index.html`, `sitemap.xml`, 기본 메뉴가 들어 있는 HTML 18개.
- 배포 전에 제미나이와 지피티의 검토를 받아 공식 자료로 확인된 지적만 반영했습니다.
- 검증: 링크 33개의 접속, PC·모바일 화면, 지역 선택, 두 메뉴 파일의 일치를 확인했습니다.
- 배포: PR 검사 통과 후 야간 배포에서 병합할 예정입니다.

## 2027-01-02 — 시장동향과 가격지수 페이지 합치기

- `journal/price-indices.html`의 지수 그래프와 오른·내린 지역 표를 `market-insight/index.html`로 옮겼습니다. 새 파일은 `market-insight/price-index.js`와 `price-index.css`입니다.
- 위에서 시·군·구를 고르면 그 시·도의 지수를 보여 주고, 시·군·구 지수가 없다는 안내를 붙입니다. 실거래 중위가격과 공식 지수는 구역, 그래프, 출처를 나눴습니다.
- 옛 가격지수 주소는 지우지 않고 통합 페이지의 지수 구역으로 이어지게 했습니다. 메뉴는 '시장동향·가격지수' 하나로 줄였습니다.
- 검증: PC(1280px)와 휴대폰(375px) 화면, 지역 변경, 옛 주소 이동을 로컬에서 확인했고 변동률을 원자료와 대조했습니다.
- 첫 화면을 전국으로 바꾸고 시·도를 고르는 구역을 넣었습니다. 전국 중위가격은 시·도 값의 평균이 아니라 공개된 월별 거래 전체로 계산해 `journal/data/market-series/00.json`에 담았습니다(매매 198개월, 전월세 156개월).
- 전국 자료는 `build_market_series.py`가 함께 갱신합니다. 시·도 건수 합계와 전국 건수가 다른 달은 공개된 거래 자료로 다시 계산하고, 빠진 시·도가 있는 달은 비워 둡니다.
- 검증: 354개월 모두 전국 건수가 시·도 합계와 같았고, 일부러 지운 달이 같은 값으로 다시 채워지는지 확인했습니다.
