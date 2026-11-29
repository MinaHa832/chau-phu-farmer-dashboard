# 메콩쑥쑥 최종 통합·배포 전 검수 원장 (2026-11-29)

## 1. 소스 통합과 충돌 해결

- 기준: origin/main `f6c742a11c2b01bf5ee41c8648cb4da50ef82984`.
- 우선 1: 팀원 화면 통합 `feature/integrate-v61-awd-functional-parity`, PR #21, UI 변경(역할 2단계 진입, `index.html` 16주 일별 AWD, `role-portals.js`, `shared-portal.js`, `awd-daily-view.js`, `v61-parity-ui.js`, `formula-engine.js`) 유지. 이 병합은 UI 트리를 첫 merge 결과로 사용.
- 우선 2: `feature/water-asset-operator-profiles`, PR #25에 누적된 self-pump(1), independent-delivery(3), risk cases(4), atlas profiles(6)를 두 번째 merge parent로 반영.
- 두 브랜치에서 동일 경로로 새로 만들어 충돌한 `benefit-settlement.js` 및 `tests/benefit-settlement.test.cjs`는 더 최신 기능 브랜치 것을 적용. 비교 결과 *기존* `C0/C1`, 전기·연료 비용 대조, 항목 결측·중복 검사 및 `B=max(0,C0-C1)` 데모 계산부는 동일. 달라진 출력·보안 정책: 60:25:10:3:최대2%, 자가양수 지원 상한과 HELD, 실제 3단계 승인 전 PAYABLE 차단.
- UI 쪽 `benefit-workflow.js`의 기존 가격·운영입력 화면 및 `v61-formula-registry.js` 시연 산식 등록 UI는 유지. V61 산식 등록은 **DEMO_ONLY**, LIVE 정산 등록/승인으로 오인하지 않는다. 별도 `self-pump-support.js`는 `calculateSettlement()` 결과를 받아 배분; 독립적인 두 번째 B 산식을 만들지 않는다.
- feature 전용 `api/cases.js`, `api/delivery.js`, `delivery-compliance.js`, `risk-case-portal.js`, `case-delivery-bridge.js`, `asset-operator-profiles.js` 및 새 SQL 파일만 추가. `workspace-features.js`는 동적으로 신규 패널을 적재하며 기존 최상위 탭/지도 객체를 교체하지 않는다.
- `water-flow.js`, `weekly-supply.js`, 기존 `api/{shared,session,mrc,history,weather,weather-history}.js`, 원본 `data/rmu-18-boundaries.geojson`, 기존 3개 DB migration은 main과 동일해야 한다. CI의 byte comparison으로 검증.
- PR #21 원본 코드는 수정하지 않았으며 두 병합은 **통합 브랜치에서만** 처리. 기존 운영·정산·감사 레코드 소급변경 없음.

## 2. 적용 전 필수 백업 및 승인

**중요: 이 PR 생성/CI 실행으로는 실제 Supabase 데이터베이스가 전혀 변경되지 않는다.**

1. 운영환경과 물리적으로 분리된 **스테이징 Supabase 프로젝트**를 먼저 준비하고, 초기 마이그레이션 및 시연 데이터로 재현한다. 실 사용자·운영 DB 사본을 공개 시연 프로젝트에 반입하지 않는다. 실제 운영 DB 연결값을 GitHub Actions/채팅에 공개하지 않는다.
2. 운영 DB 작업이 별도 승인될 때만 승인서에 담당자, 환경, migration SHA, 적용시간, 검토자, 백업 식별자, 복구 담당자와 rollback 결정을 기록한다.
3. Supabase의 프로젝트 백업·PITR 이용 가능 여부를 점검하고, 실행 전 DB 전체 스냅샷을 생성·복구시험한다. 가능한 경우 접근권한이 허용하는 범위에서 `pg_dump -Fc -f /secure/location/mekong-pre-v61.dump "$DATABASE_URL"`로 별도 암호화 보관. 그 연결값은 운영자 보안 저장소에서 주입하며 명령·CI 로그에 노출하지 않는다.
4. `public.mekong_profiles`, `public.mekong_farms`, `public.mekong_items`, `public.mekong_settings`, `public.mekong_audit`과 `mekong_demo` 스키마, 적용된 함수 정의·기존 권한/GRANT 및 Supabase Auth 계정·역할 승인 상태에 대한 복구 가능 스냅샷을 확인한다.
5. `BEGIN...COMMIT`가 있는 SQL도 작업 전 백업을 대신하지 않는다. 적용 전 스키마 diff, 문법·권한·기존 데이터 영향 확인 및 스테이징 실제 로그인 재검증 후 운영 승인 요청. `DROP TABLE` 등을 자동 롤백 수단으로 쓰지 않는다.

## 3. 새 프로젝트의 마이그레이션 순서

기존 운영 DB에 이미 적용된 파일을 중복 재실행하거나 이전 버전으로 덮어쓰지 않는다. 각 SHA/실행 이력을 먼저 대조한다.

| 순서 | 파일 | 의존관계·영향 |
|---|---|---|
| 1 | `supabase/migrations/202611260001_shared_portal.sql` | 프로필/농가/공용 항목/설정/감사 및 서버 보안 RPC의 기본 구조 |
| 2 | `supabase/seed.sql` | 18 RMU×3 = 54개 데모 농가(기존 실 운영수정 불덮어쓰기 확인) |
| 3 | `supabase/migrations/202611260002_shared_demo.sql` | 운영 데이터와 분리한 비공개 `mekong_demo` 스키마 |
| 4 | `supabase/demo-seed.sql` | 시연 전용 54개 농가·설정; 실제 운영 계정 복제 금지 |
| 5 | `supabase/migrations/202611270001_roles_flow_notices.sql` | 5역할/공급·안내 흐름 확장; 기존 shared RPC를 이전 버전으로 회귀 금지 |
| 6 | `supabase/migrations/202611290001_delivery_compliance.sql` | 급수이행 검증 `mekong_delivery_checks`, 승인 `mekong_delivery_approvals`, 독립검증 RPC |
| 7 | `supabase/migrations/202611290002_risk_cases.sql` | 위험신고/사건 상태전이·알림·운영일정 오버레이·감사 RPC |
| 8 | `supabase/migrations/202611290003_case_safety.sql` | **002 후에만** 수질 기준/독립 재측정/시설 중단·재개 증빙 RPC |

실서비스가 이미 1~5까지 사용 중이라면 **6→7→8만** 스테이징에서 먼저 적용하되, 정의/권한 diff 검토가 전제다. 스테이징 CI의 PGlite 통합검사는 SQL 로직·권한을 시험하지만, Supabase 관리서비스의 실제 OAuth/Auth, 네트워크, 복구, 실사용자 데이터 마이그레이션까지 검증하지는 않는다.

참고: `benefit-settlement.js`와 `self-pump-support.js`는 계산 모듈이며 별도 정산 지급용 스키마·금융 이체 RPC를 생성하지 않는다. 결산 실지급과 인증서버의 최종 정산 승인은 여전히 별도 작업이며, 브라우저 플래그만으로 결제할 수 없다.

## 4. Vercel, Supabase, MRC 및 기상 환경

Vercel **Root Directory**: `chau-phu-full-program-deployment`.

필수 (Preview는 반드시 스테이징 프로젝트로):
- `SUPABASE_URL`: Supabase 프로젝트 URL.
- `SUPABASE_PUBLISHABLE_KEY` (구형 프로젝트는 `SUPABASE_ANON_KEY` 가능): 공개 가능 키지만 접근정책/서버 호출 보안 유지.
- `PORTAL_REQUIRE_AUTH=1`: 백엔드 미설정 시 실운영 접근을 차단.
- Vercel의 `VERCEL` 및 HTTPS 관련 환경은 플랫폼에서 설정하므로 임의 비활성화하지 않는다.

**금지**: `service_role`/DB 비밀번호를 클라이언트 환경변수, GitHub 저장소 또는 공개 페이지에 저장하지 않는다. Supabase Auth **Confirm email**, Site URL, 각 Preview/Production redirect URL, 승인 관리자의 bootstrap과 SMTP 제한을 점검한다. `supabase/SETUP.md` 참조.

외부 출처는 기존 코드를 유지했다:
- MRC는 실시간 센서 직결이 아니라 `lib/mrc.js`가 지정한 Google Sheets CSV `MRC_latest`, `MRC_history`를 `/api/mrc`, `/api/history`로 읽는다. 공유권한, CSV 컬럼, 관측시각, Châu Đốc (stationId `039801`)의 존재 및 세 관측소의 최신성/실제 갱신작업을 별도로 확인한다. MRC 수위는 실제 RMU 펌프 유량/공급능력을 자동 입증하지 않는다.
- `/api/weather`, `/api/weather-history`는 Open-Meteo Forecast/Archive API를 서버에서 읽는다. 장애 시 실패를 명시하며 임의 0 또는 추정 공급량으로 처리하지 않는다.
- 실제 Vercel Preview 엔드포인트 `/api/session?action=status`, `/api/mrc`, `/api/history`, `/api/weather`, `/api/weather-history`에 대해 **HTTP 200, 데이터 스키마·관측시각·출처·타임존·freshness** 검증이 필요하다. 체크가 통과하기 전까지 현재 운영 연동을 VERIFIED라고 보고하지 않는다.

## 5. 배포 전 12개 검수 항목/증거 구분

| 번호 | 검수 내용 | 자동검사 범위 | 미검증/수동 선행조건 |
|---|---|---|---|
| 1 | 18 RMU·54 농가 | PGlite seed 회귀 및 지도 ID 검사 | 운영 실 DB 동기화 |
| 2 | 농민/운영자 최초 선택 | V61 브라우저 게이트 검수 | 실제 Supabase 계정 승인 |
| 3 | AWD 16주/일별 상세 | V61 계산·렌더/브라우저 검수 | 실제 현장 안전 AWD 승인 |
| 4 | 농가·RMU 계획/공급/배분 | 기존 엔진 불변 검사 + 단위테스트 | 실계측 관개 공급 가능성 |
| 5 | 60:25:10:3:최대2 | 정산/자가양수 모듈 단위 테스트 | 실제 계약서·공식 승인 |
| 6 | 자가양수 적격·상한 | 누락·중복·지원액·보류 단위 테스트 | 실 계측·계약 증빙 |
| 7 | 급수이행 O/X와 25% 보류 | PGlite·엔진·서버 역할 테스트 | 현장 말단 도달·제3자 실제 증빙 |
| 8 | 신고·조정·재게시·검증·통지 | PGlite 상태전이 및 역할 구분 | 실 Supabase/다른 기기 조회 |
| 9 | 지도 수로/펌프→가상 프로필 | 54개 ID 및 Chromium 지도 클릭 | 실제 관리기관·시설 인명 미확정 |
| 10 | 실제 Supabase DB/RLS·다중 사용자 | PGlite 권한 로직 검사만 | **운영/staging 실 서비스 UNVERIFIED** |
| 11 | MRC·Open-Meteo | 원본 API 파일 보호 | **외부 네트워크/관측 신선도 UNVERIFIED** |
| 12 | PC·모바일·KO/VI/EN | Chromium UI 테스트 | 실제 운영 계정 전 조합/실기기 검수 |

**테스트 용어**: `PASS`는 실행된 시험만, `FAIL`은 확인된 실패, `UNVERIFIED`는 실제 시스템 접근 또는 증빙 부족으로 미검증. PGlite, Chromium 오프라인 데모는 실제 Supabase 다중 사용자 운영의 보증이 아니다.

## 6. 실제 운영 승인 전 최소 Gate

- GitHub PR 리뷰에서 충돌해소/기존 알고리즘 보호·보안 검토 서명.
- `npm ci && npm test` 전체 PASS, V61 UI 기능검사, Chromium 프로필 QA, 스테이징 실제 SQL 적용/복원/권한/RPC E2E PASS.
- 스테이징에서 farmer/operator/cooperative/platform/manager **서로 다른 실제 승인된 계정**으로 동일 `caseId` 생성·조회·각기 필요한 단계에만 수정, 역할 교차권한 거부, 증빙·이력/동시수정 충돌 테스트. demo persona의 실제 사건·정산 승인 차단.
- 승인된 `planning` 이전/이후 버전과 원 AWD 계산·급수 작업기록 불변 확인. 신고/제3자 검증 결과와 성과보수 HOLD 연결 테스트.
- 실제 수질·펌프 위치·수요·절수량은 미검증으로 표시; 시연값의 현장 실행·자동 시설정지·자동 이체 불가.
- MRC/기상 공급자 연결과 실패 시 안전 대응, 관련 로그·관측시각 확인.
- 최종 운영승인·DB 백업·복구 테스트 결과가 없으면 **Draft PR 유지 및 운영 반영 금지**.

## 7. CI / 결과 링크

- 통합 PR에서 `Risk case and existing regression tests`가 `npm test` 및 PGlite SQL/역할 회귀를 실행한다.
- `V61 functional parity and protected-core checks`는 실제 Chromium AWD/게이트와 주간 일별 정합을 검사한다. 기존 UI 전용 PR의 전면 `api/SQL/data` 무변경 규칙은 기능 확장과 충돌하므로 **main 기존 원본 파일만 byte parity**로 보호해 통합 CI에서 신규 기능 추가를 허용했다.
- `Water asset operator profiles validation`는 실제 Chromium에서 farmer→지도 클릭, 모바일, 3언어, 사진 fallback을 확인하고 PNG 아티팩트를 저장한다.
- 각 CI 최종 링크/실패/환경 미검증 상황은 PR 본문에서 검증 종료 후 별도 확정한다. 운영 DB와 main은 변경하지 않는다.


## 8. 2026-11-29 실제 서비스 연결 재검수 (새 검증 Gate)

**새 검증을 추가했으므로 예전 모든 Check PASS라는 결과는 현재 PR의 최신 검증 상태를 대신할 수 없다.**

- 원래 기준 HEAD `2346a53f`의 162개 Node/PGlite 테스트, V61·지도 Chromium 및 Vercel 빌드는 성공했다.
- Vercel 연결을 통해 프로젝트 `mekong3/chau-phu-farmer-dashboard` 조회 시 **403 FORBIDDEN**: 연결 자체는 존재하지만 `mekong3` 팀 범위에 대한 접근 승인이 없다. 가용 도구에서는 팀 접근 승인 링크를 발행하는 기능을 노출하지 않는다. 재설치나 실제 운영 DB 키 제공으로 우회하지 않는다.
- 실제 외부 GitHub Actions [Preview API smoke #46247099207](https://github.com/MinaHa832/chau-phu-farmer-dashboard/actions/runs/46247099207)의 5개 `GET` 요청은 모두 **HTTP 401**: `/api/session?action=status`, `/api/mrc`, `/api/history`, `/api/weather`, `/api/weather-history`. 이는 배포 보호/인증 상태를 먼저 확인해야 함을 뜻하며 API 내부 장애·정상 동작 어느 쪽도 단정할 수 없다.
- `.github/workflows/preview-api-staging-smoke.yml`: PR에서 외부 5개 GET을 실제 실행, 비정상 응답 시 **실패로 기록**. 공개 시연 환경으로 운영 서버 자격증명 반입 금지.
- `.github/workflows/staging-protected-api-smoke.yml`: 운영자 승인된 GitHub `staging` environment의 `VERCEL_AUTOMATION_BYPASS_SECRET`로만 수동 재검증. 해당 시크릿은 Vercel Deployment Protection의 **Protection Bypass for Automation**을 팀 소유자가 공식 설정하여 생성한 후 GitHub `staging` environment secret에 직접 저장한다. 채팅·PR·스크립트에 실제 값을 넣지 않는다. 수동 실행 workflow는 `integration/mekong-final`에만 허용한다. staging environment에 required reviewers 설정이 없으면 실사용 credential을 배치하면 안 된다.
- `.github/workflows/staging-supabase-readonly.yml`: 별도 독립 Supabase 스테이징의 `STAGING_DATABASE_URL`를 **protected staging environment secret**으로 연결한 뒤 수동 실행. PostgreSQL 읽기 전용 트랜잭션과 세션 설정으로 54 농가/18 RMU, 신규 001/002/003 객체/RPC, RLS 및 직접 쓰기 권한 부재를 검증한다. 이는 SQL을 실제 적용하는 검사가 아니며, 적용/실복구/다중 계정 검사를 대신할 수 없다.
- `main`의 GitHub branch protection은 OFF, repository Rulesets는 빈 목록으로 확인됐다. Vercel Production Branch와 automatic Git deployment 설정은 Vercel 팀 접근권한이 없으므로 여전히 **UNVERIFIED**. Vercel의 일반 Git 연동은 production branch push를 자동 배포할 수 있으므로 안전 검증 전 main merge 금지.

### 관리자가 직접 해결해야 하는 남은 차단 조건

1. Vercel 팀 소유자가 현재 연결 계정의 **`mekong3` 팀 범위 접근**을 승인한다. 승인 후 프로젝트 Settings의 Git/Production Branch/Deployment Protection과 Preview·Production 환경변수 **이름과 할당 범위만** 재검증하며, 실제 secret 값은 조회·복사하지 않는다.
2. GitHub **Settings → Environments**에서 protected `staging` 환경과 required reviewers를 구성한다. `VERCEL_AUTOMATION_BYPASS_SECRET` 및 독립 스테이징 전용 `STAGING_DATABASE_URL`을 각각 승인된 관리자만 설정한다. Staging DB를 운영 DB와 동일한 프로젝트/호스트로 설정하지 말아야 한다.
3. 별도 Supabase staging에서 운영자 승인하에 001→002→003 migration을 적용하고, 적용 전후 기존 데이터 count/스냅샷 및 복구 검증 로그를 남긴다. 위 read-only preflight 실행과 **5개 역할별 실제 Supabase Auth/JWT/RPC 및 다중 기기 결과 공유 테스트**를 진행한다.
4. 보호된 Preview의 5개 실제 API 조회를 인증된 staging job으로 재실행한다. 200/JSON schema만으로 MRC **관측시각과 센서 freshness**를 자동 인증하지 않는다. 별도로 원자료 관측시각과 출처/Google Sheets 갱신주기를 검증한다.
5. GitHub branch protection/Rulesets에서 검증된 CI·리뷰를 required로 설정하고, Vercel Production Deploy Checks와 production branch 자동 배포를 확인한다.
6. 최종 evidence/승인 완료 전에는 PR Draft, 운영 DB, `main` 상태를 변경하지 않는다.

**현재 최종 결론: pre-merge release verification NOT READY (외부 API 401, Vercel team 403, Supabase staging 미연결).**

## 9. 2026-11-29 후속 화면 연결·실측 접속 검수

기준은 `cd710b61717ddb8ce489f4f6232dcb166d4d3b8c`이며 별도 작업 브랜치는 `fix/final-integration-verification`이다. 아래 결과가 앞 절의 동일 항목에 대한 최신 관측이다. **운영 배포 준비 완료를 뜻하지 않는다.**

### 보완 범위

- 신고/급수 검증 UI의 누락된 `X-Mekong-Request` 헤더를 추가했다. Origin, 승인 계정, 담당 농가/RMU, 독립 검증 및 감사기록 규칙은 완화하지 않았다. 고정된 공개 오류 분류만 추가하며 SQL/공급자 원문 오류는 반환하지 않는다.
- 기존 delivery RPC에 운영자 증빙 → 플랫폼 대조 → 독립 관리자 확인 → 협동조합 검토 UI를 연결했다. 실제량은 기존 operations 기록에서 서버가 읽는다. 농민 이의 제기는 서버 계약의 `reason` 필드를 사용한다.
- `/api/workflow`는 기존 role-scoped RPC, `case-delivery-bridge`와 `risk-case-engine`의 읽기 전용 조합이다. 원 계획/물수요/배분량과 승인 일정 변경을 구분해 표시한다.
- `202611290004_delivery_gate_read_model.sql`은 **기존** 협동조합 검토 이력을 역할 범위 내에서 읽는 함수 하나만 추가한다. 기존 테이블/기록/역할/검증 산식은 변경하지 않는다. 원시 증빙·검토자 신상은 이 조회에 포함하지 않으며 금전 지급은 항상 비활성이다.
- 계정 전환 시 신고 캐시를 지우고 이전 계정의 지연 응답을 버린다. 내용이 같은 백그라운드 조회는 입력 폼을 다시 만들지 않는다.
- 신고 변경 고지를 기존 notices 저장소와 즉시 동기화한다. 원 일정/승인 변경 일정/사유를 앱 화면과 인쇄용 문서에 포함한다.
- 신규 검증·신고·고지 문구와 기존 배분 화면의 누락 번역을 ko/vi/en에 추가했다. 사용자 작성 요청/회신은 번역하지 않는다.
- 기존 고급 캘린더·자료 화면의 계획기후/관개계수 안내 문구도 번역했다. 누락 생육일의 `null~null일차`는 표시 단계에서만 ‘생육일 정보 없음’으로 바꾸며, 날짜·계수·물량을 생성하지 않는다.

### 재현한 검증

| 검증 | 결과와 한계 |
|---|---|
| Node/PGlite | **172 PASS / 0 FAIL**. 기존 162건과 새 HTTP/전환 캐시/입력 계약/다국어 검사를 포함한다. Managed Auth는 시험용 대역이며 실제 Supabase Auth 검증이 아니다. |
| 보호 코드 보존 | 기준 통합 SHA와 `index.html`, ETc/물수요, 공급·45:30:15:10 배분, 60:25:10:3:최대2 정산, delivery/risk/bridge 엔진, 역할·공유 원본, MRC/Open-Meteo 연결, 지도 및 seed 등 **23개 파일 SHA-256 동일**. 별도 `v61-check-protected.cjs` PASS. |
| 브라우저 5역할 | 독립된 로컬 PostgreSQL 시험 DB에서 농민 요청 100m³·신고 → 협동조합 접수 → 펌프 운영자 일정 변경안 → 플랫폼 게시 → 가동기록/계량 증빙 → 플랫폼 대조 → 제3자 이행 확인 → 협동조합 검토/종료 → 운영자 요청 처리 완료 → 농민의 완료·실제량 100m³·종료 결과 조회를 직접 클릭해 확인했다. 실제 외부 계정/다른 물리 기기 검증이 아니다. |
| 고지 | 종이 선택 → 변경 고지 발행 → 인쇄용 내용 생성 → 현장 전달 기록 → 농민 수신 확인이 브라우저에서 저장됐다. 인쇄 대화상자는 사용자가 취소했다. 실제 프린터 출력/현장 전달은 시행하지 않았다. 앱 고지 발행·확인은 HTTP 통합 검사로 검증했다. |
| 성과보수 | 독립 확인 전 UNVERIFIED, 확인 후 COMPLIANT, 사건 종료 후 미해결 신고 HOLD 해제를 조회했다. 추가 조회 migration까지 적용한 새 시험 DB에서 협동조합 검토 이력이 다른 역할 화면에 표시됨을 확인했다. 전체 정산·지급 승인을 뜻하지 않는다. |
| 지도 | 기존 P1 클릭 → P1 및 가상 담당자 프로필과 RMU-09 연결 확인. 실제 인력/수리 연결로 표시하지 않는다. |
| 다국어 | 농민 10개 페이지 및 플랫폼 기본 12개 페이지를 en/vi로 탐색(44개 언어별 화면)하고, 사용자 원문을 제외한 표시 텍스트에 한국어 잔존 없음 확인. 내장 수자원/기상 iframe도 en/vi 4개 조합을 확인했다. 기존 제3자 신고 카드의 실제 상태 전환 문구도 en으로 확인했다. 미방문 상태/모든 네이티브 대화상자의 번역 완전성까지 인증한 것은 아니다. |

### 운영 환경에서 확인된 사실

- Vercel 관리 화면: 운영 소스는 `main`의 `f6c742a11c2b01bf5ee41c8648cb4da50ef82984`. **“To update your Production Deployment, push to the main branch.”** 안내를 직접 확인했다. 따라서 main 병합은 운영 자동 배포를 시작한다.
- Supabase 운영 프로젝트 읽기 전용 점검: `farms=54`, `rmus=18`, 승인 역할 계정 없음. `mekong_delivery_snapshot`, `mekong_case_snapshot`, `mekong_case_safety_snapshot`은 모두 미설치다. 새 004 역시 운영에 적용하지 않았다. 운영 데이터/권한을 수정하지 않았다.
- 사용자는 별도 검증 프로젝트와 승인된 5역할 실제 계정이 **아직 준비되지 않았다**고 확인했다. 백업 복원 연습과 실제 다중 기기 검증은 미실시다.
- 운영 API 초기 5개 GET은 200/schema PASS. 다만 이후 `/api/weather` 재조회에서 **502 `weather_connection_failed`를 2회 관측**했다. 같은 시점 직접 Open-Meteo 조회는 200이었다. 마지막 재조회(2026-11-29 13:06 UTC)는 200, 관측시각 20:00 Asia/Ho_Chi_Minh로 회복됐다. 간헐 장애의 원인이 규명됐다고 선언하지 않으며 임의 가상 실측값으로 대체하지 않는다.
- MRC CSV mirror 조회 시 Châu Đốc 0.741m, Tân Châu 0.72m, 관측시각 `2026-11-29T19:15:00`(베트남 현지시각), mirror 수집 `2026-11-29T21:29:49+09:00`를 확인했다. Vàm Nao는 NODATA/빈 값이다. history 4,644건, Open-Meteo 과거 2026-11-22~28 168시간을 확인했다. 상세는 [관측 요약](qa-20261129/observations.json)에 있다.
- 통합 Preview의 외부 GET 5개는 계속 401이므로 최신 Preview의 API·DB 실검증 PASS가 아니다. [운영 초기 응답](qa-20261129/production-api-initial.md), [Preview 응답](qa-20261129/integration-api-initial.md)을 구분해 보관한다.

### main 병합 전 남은 조건

1. 운영과 분리된 Supabase 검증 환경 및 승인된 실제 5역할/타 RMU 계정 준비. 운영 비밀 값을 채팅·PR에 남기지 않는다.
2. 백업/복구 및 기존 plan/items/audit 보존 확인 후 새 migration **202611290001 → 002 → 003 → 004** 검증. 004는 읽기 전용 검토 이력 함수다. `scripts/staging-db-readonly.sql`은 004 실행 권한까지 점검한다.
3. 보호된 최신 Preview에서 실제 사용자·다른 기기의 신고/검증/고지/공유 흐름 검증. 승인 수량·시즌·기한이 없는 과거 계획은 검증 완료로 꾸미지 말고 새 승인 버전을 준비한다.
4. 운영 Open-Meteo 간헐 502의 원인 및 지속 회복 상태, MRC mirror 갱신, Vàm Nao 결측 표시를 확인한다.
5. 최종 통합 SHA의 CI/브라우저/실환경 결과가 충족된 뒤 PR #26을 main에 병합한다. 현재는 **HOLD**, main 병합 커밋은 없다.

## 10. 별도 Supabase의 실제 인증·RPC 검수 및 기상 전송 보완

이 절은 앞 절의 **staging 미준비** 항목을 갱신한다. 기준 통합은 `823d8986e50178c0a367c38c46512223fee58698`, 후속 작업 브랜치는 `fix/staging-validation-20261129`다. 운영 프로젝트와 main은 변경하지 않았다.

### 별도 DB와 실제 계정

- 사용자가 생성한 `mekong-staging-final` (`rxusdmhyyguklpwhbdcu`)에 원본 migration과 seed 9개를 정해진 순서대로 실행했다. 새 004까지 모두 SQL Editor 성공을 확인했고, 읽기 전용 사전 검사가 **18 RMU / 54 농가 / 별도 시연농가 54**, 필수 RPC·RLS·직접 테이블 접근 차단을 확인했다. 파일 해시·순서는 [setup](qa-20261129/staging-setup.json), 실제 익명 API 차단과 이메일 인증 활성 상태는 [network](qa-20261129/staging-anon-network.json)에 있다. SQL Editor 적용이며 Supabase CLI migration-history 등록을 했다고 주장하지 않는다.
- Vercel의 `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`를 **integration/mekong-final Preview에만** 덮어썼다. 기존 Production 설정 및 다른 브랜치 기본 설정은 수정하지 않았다. 재배포 `dpl_5fUejjw6z6ZXwGFWU7XAnVyRwoZG`는 같은 `823d898`로 Ready다.
- 사용자가 Supabase 관리자 화면에서 가상 QA 인물 5개를 실제 Auth 계정으로 만들었다. **실제 메일함 소유·메일 발송 검증은 아니다.** 최초 플랫폼 계정만 기존 bootstrap 방식으로 승인하고, 나머지 4개는 실제 플랫폼 로그인 세션의 기존 `member.update` RPC로 승인했다. 기존 권한·감사 엔진을 대체하거나 인증을 모의 응답으로 바꾸지 않았다.
- 임시 로컬 검증 화면의 첫 버전에 스크립트 문법 오류와 GET 폼 기본 동작이 있어, 사용자가 입력한 검증 비밀번호가 localhost 주소에 포함되는 문제가 있었다. 값은 읽거나 보고서에 수록하지 않았다. 화면을 POST 전용·명시 확인 방식으로 고쳤고, 사용자가 **5개 비밀번호를 모두 변경**한 다음 새 비밀번호 로그인을 확인했다. 브라우저 이력을 삭제했다고 주장하지 않는다. 해당 임시 도구는 제품/배포 소스에 포함하지 않으며 비밀번호·토큰을 파일로 보관하지 않는다.

### 실제 Supabase 통합 검사

원본 HTTP handler → 실제 Supabase Auth/JWT → PostgREST/RPC → 별도 DB로 검사했다. 로그인 쿠키는 역할별 독립 HTTP 세션 메모리에만 유지했으며 서비스 역할 키를 쓰지 않았다. 결과는 [real-auth](qa-20261129/staging-real-auth.json)다.

- 승인 전 계정 차단, 농민 1농가 / 협동조합·운영자 담당 RMU 3농가 / 관리자·플랫폼 54농가, 타 RMU 수정 거부.
- 농민 요청 100m³ → 협동조합 접수 → 운영자 일정 변경안 → 플랫폼 게시 → **두 번째 농민 세션**의 변경 일정 확인. 원 게시 계획/수량은 불변.
- 실제 공급 기록 → 운영자 증빙 → 플랫폼 대조 → 독립 관리자 확인 → 협동조합 검토. 자기 승인 거부, 독립 확인 전 UNVERIFIED, 확인 후 COMPLIANT. 원시 증빙·이력은 농민에게 숨김.
- 사건 종료 → 요청 완료 100m³ → 다른 농민 세션 조회, 앱/종이 선택·발행·전달 기록·수신 확인, 실제 지급 비활성.
- 이 수량·일정·증빙은 **격리 DB의 합성 프로토콜 시험 자료**다. 1주 100m³ fixture로 실제 농업 수요·수리 유량·현장 도달·16주 산식 정확도를 실측 인증한 것이 아니다. 기존 18/54와 게시 계획 불변도 재확인했다.
- 같은 원본 화면을 실제 Auth 세션으로 농민 요청/고지, 운영자 요청, 독립 관리자 검증, 협동조합 고지, 플랫폼 계정 페이지에서 직접 열었다. 완료 100m³·종이/앱 수신 확인·5개 승인 계정 및 역할 범위를 확인했고, 농민 고지 영어·플랫폼 계정 베트남어 표시를 확인했다. 일부 54농가 화면의 자동 조작 대기 초과 후 정상 로드를 확인했으며 즉각 응답을 보장하지 않는다.
- 서로 다른 **물리 기기**와 실제 이메일 전달은 아직 별도 확인이 필요하다. 로컬 웹 화면 검수와 실 배포 로그인 검수를 구분한다.

### 기상 API 재현과 최소 보완

인증된 최신 Preview의 session/MRC/history/weather-history JSON을 읽었고 Vercel Request Logs의 200을 대조했다. MRC는 20:15(베트남) Châu Đốc 0.778m / Tân Châu 0.847m, history 4,652건으로 갱신됐다. Vàm Nao는 계속 NODATA다. 현재 기상은 같은 배포에서 200 이후 **502**를 재현했으며 함수 실행 110ms, 공급자 HTTP 상태는 기존 오류 처리/로그에서 확인되지 않았다. [상세](qa-20261129/staging-preview-browser-api.json).

`lib/weather.js`의 **getJson 전송 처리만** 다음과 같이 보완했다. `makeWeatherUrl`/`makeHistoryUrl`, API handler, 출처·요청 항목·좌표·타임존 및 산식은 바꾸지 않았다.

- 네트워크·타임아웃 또는 HTTP 429/5xx에 한해 동일 GET을 최대 한 번 재시도한다. 전체 28초 한도와 기존 30초 함수 한도를 유지하며 긴 Retry-After는 재시도하지 않는다.
- 4xx 입력 오류·잘못된 JSON은 즉시 실패한다. 끝까지 실패하면 기존 API 오류를 유지하고 값 0/가상 관측값을 생성하지 않는다.
- 실패 종류·HTTP 상태·시도 수만 기록한다. 요청 URL·응답 본문·원문 진단·인증정보를 기록하지 않는다.
- 추가 5개 전송 회귀를 포함한 **177 PASS / 0 FAIL**. 실제 Vercel 재배포 후 재확인은 별도로 기록해야 하며, 재시도 추가만으로 원 공급자의 간헐 장애가 해소됐다고 선언하지 않는다.

### 현재 남은 운영 병합 조건

최신 코드의 CI 및 Preview 재검수, 실제 배포 로그인·다기기 확인, 운영 전체 DB/Auth의 안전한 백업·복원 검증과 운영 migration 적용 준비가 남아 있다. 운영 Free Plan은 프로젝트 자동 백업이 없음을 확인했다. **main 미병합 / 운영 DB 변경 없음**을 유지한다.

### 배포 로그인 추가 확인과 화면 보완

사용자가 Preview 로그인 후 화면이 그대로라고 보고했다. Vercel 기록은 `action=login` POST 400과 **rxusdmhyyguklpwhbdcu.supabase.co/auth/v1/token** 호출을 확인했다. 연결 대상이 운영 DB라는 증거는 없으며 올바른 검증 프로젝트로 요청됐다. 입력 필드는 도구에서 `<redacted>`로 보호되므로 값 비교로 이메일 오입력을 판정할 수 없다. 앞서 이메일 오류로 단정한 판단은 철회했다. 비밀번호·입력 원문은 수집하지 않았다.

화면 하단의 작은 인증 오류가 눈에 띄지 않는 문제를 재현해 `shared-portal.js`의 **표시 부분만** 보완했다. 기존 오류 메시지를 입력칸 위에 두고 강조·초점을 주며, 요청 중 버튼은 ko/vi/en의 ‘계정 확인 중’ 상태를 표시한다. 폼의 기본 제출은 POST로 지정했다. 승인 판정·API transport·snapshot 역할 mapping·command 보호 구간은 원본과 동일하다. 실제 Supabase에 존재하지 않는 QA 식별자의 단일 실패 로그인을 통해 오류가 상단에 표시되고 버튼이 복원됨을 로컬 브라우저에서 확인했다. 이 화면 보완은 올바른 비밀번호의 배포 로그인 성공을 대신하지 않는다.


## 11. 2026-11-30 실제 배포·다기기 확인 및 운영 DB 준비

이 절이 앞 절의 로그인·백업·운영 migration 미완료 상태를 갱신한다. 실행 코드 기준은 PR #28이 포함된 `cfe1cc8f51f8d57eb53726c9c90a5e461b867cc5`다.

- 사용자 입력 비밀번호를 조회하지 않고 실제 Preview의 농민 로그인을 확인했다. Supabase의 앞선 오류는 `400 Invalid login credentials`였으며, 농민 계정의 비밀번호를 사용자가 새로 설정한 뒤 실제 배포에서 로그인했다. 농민 담당 범위는 RMU-01의 1농가이고 완료 요청·실제 공급 100m³, 종료 신고, 독립 이행 확인 및 앱/종이 고지 ‘농가 확인됨’을 직접 관찰했다.
- 사용자는 **별도 휴대폰의 펌프 운영자 계정**에서도 로그인과 같은 주차의 완료 100m³ 표시를 확인했다고 답했다. 휴대폰 화면을 에이전트가 직접 조작하거나 캡처한 것은 아니다. 다섯 역할의 실제 Auth/RPC 검사는 앞 절과 같으며, 이 확인은 합성 staging 기록의 공유 검증이다. [배포/기기 기록](qa-20261129/staging-deployed-ui.json).
- 임시 농민 비밀번호 설정 파일을 작업 트리에서 삭제하고 메모리 기반 로컬 Auth 검증 서버를 종료했다. 비밀번호·토큰을 제품 소스/보고서에 보관하지 않았다. 기존 5개 계정과 사용자의 새 비밀번호는 별도 검증 프로젝트에만 존재한다.
- 최신 Preview에서 session/MRC/history/weather/weather-history의 JSON 계약이 모두 유효했다. MRC mirror는 21:45 베트남 관측의 Châu Đốc 1.503m / Tân Châu 1.367m으로 갱신됐고 history 4,664건이다. Vàm Nao는 NODATA 그대로다. 현재 기상은 22:00 베트남, 과거 기상은 168시간이다. 이 재조회는 브라우저의 JSON 본문 검사이며 HTTP 상태를 별도 채집했다고 주장하지 않는다. 간헐 장애의 영구 해소·실제 RMU 유량을 인증하지 않는다. [최종 관측 요약](qa-20261129/staging-preview-api-final.json).

### 백업·복원과 운영 DB 변경

운영 앱 데이터 10개 테이블·기존 함수 정의·권한·스키마 메타데이터를 소유자 전용 비공개 파일 `production-application-20261130.json`으로 보관했다. 원본 파일은 Git/PR에 올리지 않는다. SHA-256은 `1a5958365ff35252edfa041fb34256d164f3a98be49973a14c234fc7f0db43b1`이다.

이 백업을 빈 로컬 PostgreSQL(PGlite)에 복원해 10개 테이블의 각 행을 정규화한 SHA-256이 원본과 일치함을 검증했다. 같은 복원 DB에 001→002→003→004를 적용한 후에도 기존 모든 행이 동일했다. Auth는 FK 식별자만 있는 대역이므로 **관리형 Supabase Auth 비밀번호·세션·스토리지 전체 재해복구 검증이 아니다**. 이번 추가 migration은 기존 Auth를 변경하지 않는다.

운영 `cjlvlwqurcrrqsdminap`에 검수한 네 migration을 원본 순서대로 적용했고 각각 SQL Editor의 성공을 확인했다. 기존 10개 테이블의 정렬 JSON fingerprint, 기존 12개 함수의 정의와 실행 권한, Auth 계정 수가 전후 동일하다. 18 RMU·54 농가 및 시연 54농가가 보존됐으며 기존 시연의 계획/설정 20건·기록 2건·감사 44건도 동일하다. 신규 4개 테이블은 비어 있고 RLS/직접 쓰기 차단, 신규 7개 RPC의 익명 차단·인증 역할 실행 권한을 읽기 전용으로 확인했다. SQL Editor 적용이므로 CLI migration history 등록은 별도 작업이다. [보존/복원 검증](qa-20261129/production-application-preservation.json).

### CI와 남은 운영 한계

`cfe1cc8`의 Node/PGlite 177건, V61 보호 원본/역할 브라우저, 지도/모바일/다국어 브라우저는 통과했다. 세 외부환경 CI 작업은 계속 실패 상태다: 무인증 Preview 401, 보호 Preview의 automation 인증 미설정, DB CI의 연결 비밀값 미설정. 이 작업을 삭제하거나 통과로 바꾸지 않았다. 실제 인증 브라우저의 API 조회와 별도/운영 DB의 읽기 전용 SQL 점검 결과를 위에 구분해 남겼다. **전체 CI가 녹색이라는 의미는 아니다.**

운영 Production 환경 변수는 기존 운영 Supabase를 그대로 가리킨다. 별도 검증 DB는 integration Preview 브랜치에만 연결됐다. 실제 메일함 인증·메일 발송, 물리 프린터 출력/종이 전달, 실측 유량 보정, 실제 금전 지급/펌프 제어는 검증 완료에 포함하지 않는다. 운영 Auth 계정은 1개·승인 역할은 0개인 기존 상태를 보존했다. 검증용 계정·가상 가동/정산 기록을 운영에 복사하지 않았다.
