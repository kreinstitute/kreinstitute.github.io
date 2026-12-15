# KREI 청약 인사이트 - 기술 아키텍처

## 배포 구조
- 기존 연구회 홈페이지: GitHub Pages, 저장소 루트
- 청약 인사이트: 별도 Vercel 프로젝트
- Vercel Root Directory: apps/subscription-insight
- 추후 독립 저장소로 이전 가능한 디렉터리 구조

## 목표 처리 흐름
공식 공급기관 자료 또는 사용자 PDF
→ 수집 어댑터 / 업로드
→ 원본 문서 보존 및 해시 중복 확인
→ PDF 텍스트 추출
→ 스캔 페이지 OCR
→ 페이지 단위 분할
→ AI 구조화 추출(JSON Schema)
→ 규칙 검증 및 중요 항목 검수
→ 공고·주택형·일정·자격조건 DB
→ 검색·개인별 진단·알림

## 공식 공고 수집 어댑터
기관별 커넥터는 다음 공통 필드를 반환한다.
- sourceId: 출처 식별자
- externalNoticeId: 기관 공고 식별자
- title: 공고 제목
- publishedAt: 게시일
- sourceUrl: 공식 원문 URL
- documentUrl: 원문 PDF URL
- revision: 공고 차수 또는 정정 버전
- fetchedAt: 수집 시각

기관 식별자와 문서 해시로 중복을 판정한다. 정정공고는 기존 데이터를 덮어쓰지 않고 버전으로 보존한다.

## AI 추출 필드 계약
각 추출값은 value, sourcePage, evidence, confidence, reviewStatus를 포함한다. reviewStatus는 pending / verified / rejected로 관리한다.

분양가, 접수일, 공급세대수, 신청자격, 소득·자산 기준, 전매제한, 거주의무는 원문 근거가 없으면 확정값으로 노출하지 않는다.

## 데이터 엔터티
- notices: 공고 기본정보 및 출처
- notice_versions: 정정공고 버전 및 문서 해시
- housing_types: 주택형, 면적, 공급세대수, 분양가
- supply_types: 일반공급 및 특별공급 유형
- eligibility_rules: 지역, 거주기간, 무주택, 통장, 소득, 자산 요건
- schedules: 접수, 발표, 계약 일정
- payment_schedules: 계약금, 중도금, 잔금
- source_evidence: 필드별 페이지 및 근거 문장
- user_profiles: 선택형 청약진단 프로필
- favorites / notifications: 관심 공고 및 알림

## 자동 수집 운영
1. 허용된 공식 출처 확인
2. 신규 공고 및 수정 탐지
3. 원문 보존 및 해시 중복 검사
4. 분석 작업 큐 등록
5. 추출 및 검증
6. 검수 전에는 확인 중 상태로 노출
7. 검수 완료 후 검색과 알림에 반영

공식 API 접근권한, 키, 호출 제한과 재배포 조건을 확인하기 전에는 자동수집이 활성화된 것처럼 표시하지 않는다.

## 보안
- 비회원 기본 기능은 개인정보 없이 제공
- 서버 업로드 기능 도입 시 동의 및 파일 삭제 정책 구현
- API 키는 배포 플랫폼 환경변수에만 저장
- 관리자 기능은 인증과 역할 기반 권한으로 보호
- 개인 자격진단 정보는 목적에 필요한 최소 항목만 수집
