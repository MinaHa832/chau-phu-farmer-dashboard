# V61 기능 선별 통합 검토

기준: `main` → `feature/integrate-v61-awd-functional-parity`  
원본: `소원-화면-구현:chau-phu-full-program-deployment/mekong-v61-awd-settlement.zip`

## 원본과 현재 서비스 비교

| V61 원본 | 기존 main | 통합 결정 |
| --- | --- | --- |
| `index.html`의 독립 대시보드·AWD 계산 | 현재 18 RMU/54 농가, 16주 AWD/물수요 계산, RMU 공급 및 45/30/15/10 배분 | **원본 HTML 덮어쓰기 금지 준수**. 현재 `computeWeek()` 산식을 유지하고 일별 `daily[]`, 기존 캘린더의 농가·주차 상세 버튼만 추가. |
| `role-gateway.js`의 시연용 역할 진입 | `role-portals.js`, `shared-portal.js`, Supabase 역할·담당범위 검증 | **UI 동작만 이식**. `role-portals.renderEntry()`와 `shared-portal.showGate()`의 2단계 진입 화면에 반영. 서버 승인·역할 검증 함수는 변경하지 않음. |
| `v61.js`의 접수 우선순위·처리목표·운영계획·펌프수동기록·안전 재개검토 | 급수 요청·운영 기록·신고의 기본 공유 기능 존재, 단계별 감독 규칙 미흡 | **선별 이식**: `v61-supervision.js` 순수 검증 및 `v61-parity-ui.js` 시연 화면 |
| `v61.js`의 AWD 계획·확인·변경 이벤트 및 운영 상태표시 | 주차별 AWD 계산은 기존에 존재 | **선별 이식**: 현재 `computeWeek()`의 일별 보조 결과를 표시하고 기존 `renderCalendar()`/`renderSchedule()`에 선택 주차 일별 상세·운영기록을 연결. AWD 운영 이벤트는 로컬 시연으로 구분 |
| `settlement-demo.js`의 시연 비용·성과배분 | 기존 비교는 `benefit-workflow.js`, 별도 정산 개발 브랜치에 `benefit-settlement.js` 구현 | **재이식하지 않음**. 기존 정산 개발 브랜치의 엔진·테스트를 **파일 변경 없이** 재사용. |
| `formula-engine.js`의 파싱·차원 검증 | 동일한 단위검증 범용 산식 파서 없음 | **원본 그대로 이식**. `v61-formula-registry.js`로 버전·샘플검증·독립검토·불변 실행 스냅샷 보완 |
| 원본 테스트 6개 | 기존 테스트 37개 | 원본 6개는 별도 `/tmp`에서 실행. 기존 58개를 포함한 통합 단위테스트 64개 및 Chromium 로컬 E2E를 CI에서 실행. |

## 접근·영향범위

- 기존 농가, RMU, 계획주차, 물량/전력/연료 비교 함수, Supabase 함수·스키마·공유 API는 변경하지 않는다.
- 이번 화면 보완은 `index.html`의 일별 보조 결과·캘린더 상세 링크, `role-portals.js`의 두 단계 진입·실사용 주간 일정, `shared-portal.js`의 UI 진입단계, `role-portals.css`, `awd-daily-view.js`, `v61-parity-ui.js` 및 테스트를 수정했다. `index.html`은 **교체하지 않았으며**, 기존 `main` 원본에 한정된 일별 패치를 다시 적용해 **바이트 단위로 동일함을 CI에서 증명**한다.
- V61 패널을 업무별 원래 화면의 하위 구역으로 분산했다: 농민·협동조합·펌프 운영자 `requests`, 제3자 현장관리자 `reports`, 플랫폼 `benefits`, 펌프 운영자의 AWD 이벤트 `schedule`. 농민의 기존 급수요청·처리결과·신고 UI를 그대로 재사용한다. **Supabase 모드의 신규 시연 입력은 비활성화**한다.
- 기존 요청과 연결한 감독 기록은 별도 localStorage 키 `mekong-suksuk.v61-supervision-demo.v1`에 기록된다. 기존 `requests`, `operations`, `records`를 덮어쓰지 않는다.
- 역할별 시연 화면: 농민(기존 요청 연계·처리결과 및 기존 신고 화면 재사용), 협동조합(접수우선순위·처리기한), 펌프 운영자(운영계획·수동 가동/중단·안전 검토·AWD 이벤트), 독립 검토자(운영상 이행·산식 검토), 플랫폼(산식 등록·테스트·스냅샷). 각 신규 기능은 로컬 시연이라고 명시한다.
- P0/P1/P2 감독 분류는 기존 **45/30/15/10 배분 알고리즘의 위험 가중치와 무관**하다.
- 산식 스냅샷은 `DEMO_SIMULATED` + `notPayable:true`이며 실제 납부액·감면액을 확정하지 않는다. 계약배분 계산은 기존 `benefit-settlement.js` 모듈이 담당한다.

## 현재 개발 범위의 한계와 배포 전 선행조건

1. 추가 감독 이벤트의 **서버 저장 및 신뢰할 수 있는 역할별 권한검사**는 구현하지 않았다. 실제 협동조합 공동기록으로 사용하려면 별도 SQL 마이그레이션, server-side authorization, 불변 감사이력, 충돌·동시성 정책을 검토해야 한다.
2. 안전 판정과 재개 검토는 V61 원본의 **시연 검증 규칙**을 반영한 것으로, 펌프 원격제어나 실제 취수 적합성 인증이 아니다. 수질값·적용 기준·현장 보정의 외부 검증 전에는 실제 운영 결정에 사용할 수 없다.
3. 실제 절수량 계측 미확보 시 N/A이며, AWD 건조일의 0 m³는 **계획 취수**로만 취급한다.
4. 지급 가능한 공동성과 배분에는 비교 기간·급수 적정성·증빙 검토·협동조합 승인뿐 아니라 서버 측 정산 상태관리가 필요하다.
5. 로컬 HTTP 서버에서 실제 Chromium UI E2E는 수행했으며, 역할 진입·AWD·업무 화면·3개 언어·390px 모바일이 통과했다. 다만 **실제 Vercel/Supabase 계정 연계, 서버 저장 및 기기 간 공유 E2E는 UNVERIFIED**이다. 테스트의 `/api/session` 상태는 모킹했다. **main 병합 및 운영 배포 금지**.

## 재현 테스트

CI `.github/workflows/v61-parity-audit.yml`:
- 참조 브랜치에서 ZIP SHA를 기준으로 바이너리를 읽고 압축 무결성 검사 및 **원본 6개 테스트** 실행
- 현재 통합 폴더에서 `npm ci && npm test`로 기존+신규 테스트 실행
- 신규 JS 구문 검사 및 일별 `daily[]`/정산 비교 기능의 단위테스트, `tests/e2e-v61.cjs`로 실제 Chromium E2E
- `scripts/v61-check-protected.cjs`가 역할 5종·범위·Supabase 승인/RPC 코드와 `main`의 동일성을 비교
- `scripts/v61-daily-backfill.cjs`를 깨끗한 `main` HTML에 재적용한 뒤 변경된 `index.html`과 바이트 비교
- `git diff --exit-code origin/main HEAD`로 물수요와 RMU 공급·배분, API, Supabase SQL/데이터 불변성 확인

검증 완료 전까지 PR은 Draft로 유지하고, `main` 및 운영 서비스는 변경하지 않는다.

## PR #21 화면 보완 검수 기록 (2026-11-29)

- **첫 화면**: 농민 / 운영자 2개 선택, 운영자 선택 후 협동조합·펌프 운영자·플랫폼 운영자·제3자 현장관리자 4개 역할 노출. 실제 서버 역할은 5개 그대로 유지.
- **기존 `computeWeek`**: `daily[]`에 날짜, 생육일수·단계, ET₀/Kc/ETc, 강우·유효강우, 순관개수요, 계획 취수량, 건조일, 출처·결측을 기록. 유효강우·주간 수요·AWD 건조·관개효율의 원래 계산 구문은 변경하지 않음.
- **기존 캘린더와 주간 일정**: `renderCalendar`의 각 농가·주차에 일별 상세 버튼을 추가; 실제 `renderSchedule`에 `MekongAwdDaily.render`를 연결. 선택 주차의 일별 합계와 기존 계획, RMU 배분 예정량, 실측 급수량, 변경 이력은 서로 구분. 실측 없으면 N/A.
- **기존 화면 중복 방지**: 농가의 급수 요청·신고·실제 공급 회신은 기존 UI 사용. 신규 V61 로컬 감독 이력만 해당 역할 업무 화면의 하위 구역에 배치. 운영 DB 변경 없음.
- **확인된 브라우저 시연**: Chromium GitHub Actions 성공 실행 [46235682200](https://github.com/MinaHa832/chau-phu-farmer-dashboard/actions/runs/46235682200). 농민/운영자 역할 전환, 기존 농가 선택 및 16주 일정/일별 상세, 운영자 AWD·펌프 감독, 독립 검토 탭, 플랫폼 산식, ko/vi/en, 모바일, 모킹된 Supabase 게이트를 시험. 해당 검증 주차의 주간·일별 합계는 각각 `118.56073472147158 m³`로 일치했고 브라우저 pageerror 0건.
- **UNVERIFIED**: 실제 Supabase 로그인·권한 행사·다중 기기 공유, 운영 DB의 감독이력 영속화, 실제 펌프 계측·수질 기준, 실사용 정산 승인/지급.

실제 브라우저 테스트는 **로컬 데모와 모킹된 인증 상태의 UI 검증**이며 실제 현장 급수나 서버 공동운영의 검증으로 확대 해석하지 않는다.
