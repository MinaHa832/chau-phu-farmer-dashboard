(() => {
  'use strict';

  const benefit = window.MekongBenefitComparison;
  const delivery = window.MekongDeliveryCompliance;
  const risk = window.MekongRiskCaseEngine;
  const app = document.querySelector('#rehearsal-app');
  const nav = document.querySelector('#scenes');
  const status = document.querySelector('#announcement');
  const resetDialog = document.querySelector('#reset-dialog');
  const storageKey = 'mekong-presentation.v1';
  const week = '2026-11-30';
  const date = '2026-12-03';
  const at = time => date + 'T' + time + ':00+07:00';
  const localTime = value => value ? value.slice(5, 10).replace('-', '/') + ' ' + value.slice(11, 16) : '—';
  const farm = '시연농가 A';
  const area = 'RMU-01';
  const requestId = 'REQ-DEMO-100';
  const publishedPlan = { weeks: [{ startDate: week, rows: [{ farmId: farm, plannedM3: 100 }] }] };
  const reportTypes = { DELIVERY_DELAY: '급수 지연', WATER_SHORTAGE: '급수 부족', SALINITY_WARNING: '염수 경고' };
  const caseLabels = {
    RECEIVED: '접수됨', TRIAGED: '긴급도 확인', FEASIBILITY_REVIEW: '시설 확인',
    OPERATOR_DECISION: '재급수 결정', PLAN_CHANGE_PENDING: '변경 승인 대기',
    PLAN_PUBLISHED: '변경 게시', DELIVERY_IN_PROGRESS: '가동기록 연결',
    DELIVERY_REVIEW: '독립 검증 완료', RESOLVED: '해결 확인', CLOSED: '종료'
  };
  const scenes = [
    ['saving', '9 · 절수 편익'], ['proof', '10 · 급수 이행'], ['report', '11 · 농민 신고'],
    ['platform', '12–15 · 플랫폼'], ['result', '16 · 농민 확인']
  ];
  const measuredComparison = {
    ...benefit.example, baselineStart: '2026-11-02', baselineEnd: '2026-11-08',
    currentStart: '2026-11-09', currentEnd: '2026-11-15',
    baselineEvidence: 'DEMO-METER-01', actualEvidence: 'DEMO-METER-02',
    measureBasis: 'meter', deliveryQuality: 'adequate',
    checkScope: true, checkCrop: true, checkWeather: true
  };
  const sampleDelivery = {
    seasonId: 'DEMO-2026', serviceAreaId: area, weekStart: week,
    approvedPlanId: 'PLAN-07', approvedPlanVersion: 7,
    currentPublishedPlanId: 'PLAN-07', currentPublishedPlanVersion: 7,
    approvedPlanSourceVerified: true, approvedPlanPublished: true,
    requiredDeliveryM3: 100, plannedDeliveryM3: 100, deadlineBasis: 'COMPLETION',
    approvedDeliveryStartAt: at('08:00'), approvedDeliveryDeadlineAt: at('17:00'),
    actualPumpStartedAt: at('08:00'), actualPumpStoppedAt: at('10:00'),
    measurementBasis: 'meter', materialDisputeStatus: 'CLEAR',
    operatorId: 'DEMO-PUMP', platformReviewerId: 'DEMO-PLATFORM', managerReviewerId: 'DEMO-MANAGER',
    independentReviewStatus: 'VERIFIED', independentVerifiedAt: at('15:00'),
    evidenceIndependentlyConfirmed: true
  };
  const samples = {
    A: { ...sampleDelivery, farmId: farm, actualDeliveredM3: 100, fieldArrivalStatus: 'ARRIVED',
      platformReviewStatus: 'MATCH_CONFIRMED', deliveryEvidenceIds: ['DEMO-FLOW-A'] },
    B: { ...sampleDelivery, farmId: '시연농가 B', actualDeliveredM3: 60, fieldArrivalStatus: 'NOT_ARRIVED',
      platformReviewStatus: 'MISMATCH_CONFIRMED', deliveryEvidenceIds: ['DEMO-FLOW-B'] }
  };
  const reason = '수로 연결과 공급 여유 확인 후 같은 날 재급수';
  const evidence = '시연 확인서 DEMO-PUMP-01 · 가용 120 m³ · 펌프 60 m³/h · 2시간 확보';

  const fresh = () => ({ scene: 'saving', saving: 'initial', reviewed: [], report: null });
  let state = fresh();
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const integer = new Intl.NumberFormat('ko-KR');
  const money = value => integer.format(value) + ' VND';
  const button = (action, label, secondary = false) =>
    '<button type="button" data-action="' + action + '"' +
    (secondary ? ' class="secondary"' : '') + '>' + label + '</button>';
  const actions = (...items) => '<div class="actions">' + items.join('') + '</div>';
  const panel = (role, title, content) =>
    '<section class="panel"><p class="role">' + role + '</p><h2 tabindex="-1">' + title + '</h2>' + content + '</section>';
  const line = items => '<dl>' + items.map(([key, value]) => '<dt>' + key + '</dt><dd>' + esc(value) + '</dd>').join('') + '</dl>';

  function readState() {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey));
      if (saved && scenes.some(([name]) => name === saved.scene) && Array.isArray(saved.reviewed)) state = saved;
    } catch (_) {}
  }

  function persist() {
    try { sessionStorage.setItem(storageKey, JSON.stringify(state)); } catch (_) {}
  }

  function available(scene) {
    if (scene === 'saving') return true;
    if (scene === 'proof') return state.saving === 'verified';
    if (scene === 'report') return state.reviewed.length === 2;
    if (scene === 'platform') return Boolean(state.report);
    return Boolean(state.report?.noticeId);
  }

  function savingView() {
    const stage = state.saving;
    const advanced = ['record', 'requested', 'confirmed', 'verified'].includes(stage);
    const values = stage !== 'initial' ? benefit.calculate(advanced ? measuredComparison : benefit.example) : null;
    const metrics = values ? '<div class="metrics">' + [
      ['물 사용량 감소', integer.format(values.waterDelta) + ' m³ (' + values.waterPct + '%)'],
      ['전기료 절감', money(values.electricity)], ['연료비 변화', money(values.fuel)],
      ['추가비용 반영 절감액', money(values.netCost)]
    ].map(([key, value]) => '<div class="metric">' + key + '<b>' + value + '</b></div>').join('') + '</div>' : '';
    const comparison = advanced ? '<div class="card"><h3>비교 기록 DEMO-COMP-01</h3>' + line([
      ['기준기간', measuredComparison.baselineStart + ' ~ ' + measuredComparison.baselineEnd],
      ['현재기간', measuredComparison.currentStart + ' ~ ' + measuredComparison.currentEnd],
      ['계측 증빙', measuredComparison.baselineEvidence + ' / ' + measuredComparison.actualEvidence],
      ['비교 조건', '같은 펌프·수로, 작물·면적·생육단계, 강우·날씨·공급일수 · 급수 정상']
    ]) + '</div>' : '';
    const next = {
      initial: button('example', '예시 시나리오 불러오기'),
      example: button('comparison', '새 비교 기록 불러오기'),
      record: button('request-verification', '농가 확인 요청으로 저장'),
      requested: button('confirm-comparison', '농민 · 비교 기록 사실 확인'),
      confirmed: button('verify-comparison', '제3자 · 근거 확인 완료'),
      verified: button('go-proof', 'Step 10 · 급수 이행으로')
    }[stage];
    const feedback = {
      example: '미리보기용 예시입니다. 확인 요청은 새 비교 기록으로 진행합니다.',
      requested: '농민 확인 요청을 기록했습니다.',
      confirmed: '농민의 확인을 기록했습니다.',
      verified: '비교 가능성 확인 완료 · 성과보수는 별도 검토'
    }[stage];
    const role = stage === 'requested' ? '농민' : stage === 'confirmed' || stage === 'verified' ? '제3자 현장관리자' : '펌프 운영자';
    return panel(role, 'Step 9. 절수 편익 계산과 검토',
      '<p>기준기간과 현재기간의 사용량·비용을 비교합니다. 예시의 추가비용은 300,000 VND입니다.</p>'+
      metrics + comparison + (feedback ? '<p class="muted">' + feedback + '</p>' : '') + actions(next));
  }

  function proofView() {
    const cards = Object.entries(samples).map(([id, record]) => {
      const done = state.reviewed.includes(id);
      const result = done ? delivery.evaluateDeliveryCompliance(record) : null;
      const ok = result?.complianceStatus === delivery.STATUS.O;
      const failed = result?.complianceStatus === delivery.STATUS.X;
      const title = id === 'A' ? 'A · 정상 급수' : 'B · 급수 실패';
      return '<article class="card"><h3>' + title + '</h3>' + line([
        ['게시 계획 / 실제 공급', record.requiredDeliveryM3 + ' / ' + record.actualDeliveredM3 + ' m³'],
        ['실제 가동·종료', localTime(record.actualPumpStartedAt) + ' → ' + localTime(record.actualPumpStoppedAt)],
        ['승인 기한', localTime(record.approvedDeliveryDeadlineAt)],
        ['계량기 증빙', record.deliveryEvidenceIds[0]], ['말단 도달', id === 'A' ? '도달' : '미도달'],
        ['승인된 변경', '없음']
      ]) + (done ? '<p class="' + (ok ? 'good' : 'hold') + '">' +
        (ok ? 'O · 이행 확인' : failed ? 'X · 불이행 확인 · 40 m³ 부족 및 말단 미도달' : '확인 필요') + '</p>' :
        actions(button('review-' + id, '사례 ' + id + ' 독립 검증'))) + '</article>';
    }).join('');
    const records = state.reviewed.map(id => samples[id]);
    const season = delivery.evaluateSeasonCompliance(records, { expectedObligations: Object.values(samples) });
    const saving = Math.max(0, benefit.calculate(measuredComparison).netCost);
    const bonus = delivery.evaluateOperatorBonusEligibility({ B: saving, shares: { operators: saving * .25 } }, season);
    const decision = bonus.status === delivery.BONUS.HOLD ? '성과보수 보류 · 확인된 불이행 포함' : '성과보수 검토 중 · 작기 요건 확인 필요';
    return panel('제3자 현장관리자', 'Step 10. 급수 이행과 성과보수',
      '<div class="grid">' + cards + '</div><h3>작기 성과보수 검토</h3>' +
      '<p id="bonus-result" class="' + (bonus.status === delivery.BONUS.HOLD ? 'hold' : 'muted') + '">' + decision + '</p>' +
      '<p>B × 25% = ' + money(bonus.operatorBonusVnd) + ' · 시연 정산액 0 VND</p>' +
      '<details><summary>지급 검토 요건</summary><p>작기 전체 급수 의무의 O 또는 해당 없음, 제3자 독립 검증, 미해결 급수·수질 분쟁 해소, 협동조합 최종 승인, 서버 정산 권한을 확인합니다.</p></details>' +
      (available('report') ? actions(button('go-report', 'Step 11 · 농민 신고로')) : ''));
  }

  function caseHeader(report) {
    const label = report.reply === 'DISPUTED' ? '이의 제기 · 추가 확인 필요' : caseLabels[report.status];
    return '<div class="case-head"><strong>' + esc(report.id) + '</strong><span>' + farm + ' · ' + area +
      '</span><span>' + esc(reportTypes[report.type]) + '</span><b id="case-status">' + label + '</b></div>';
  }

  function reportView() {
    const report = state.report;
    if (report) return panel('농민', 'Step 11. 농민 신고 접수', caseHeader(report) + line([
      ['연결된 급수 요청', report.linked ? requestId : '연결 안 함'],
      ['농업상 필요 마감', localTime(report.requiredByAt)],
      ['현장 내용', report.note],
      ...(report.type === 'SALINITY_WARNING' ? [['현장 염도', '측정값 없음 · 확인 필요']] : [])
    ]) + actions(button('go-platform', 'Step 12–15 · 플랫폼으로')));
    const types = Object.entries(reportTypes).map(([key, label]) => '<option value="' + key + '">' + label + '</option>').join('');
    return panel('농민', 'Step 11. 급수 위험 신고',
      '<form id="report-form"><div class="grid"><label>신고 유형<select name="type">' + types + '</select></label>' +
      '<label>기존 급수 요청<select name="reference"><option value="' + requestId + '">' + requestId + ' · 100 m³</option><option value="">연결 안 함</option></select></label></div>' +
      '<div class="grid"><label>희망 급수 시각 (베트남 현지)<input type="time" name="requested" value="08:00" required></label>' +
      '<label>필요 마감 (베트남 현지)<input type="time" name="required" value="17:00" required></label></div>' +
      '<label>현장 내용<textarea name="note" required minlength="5" maxlength="300">예정된 08:00에 급수가 시작되지 않았습니다.</textarea></label>' +
      '<label class="check"><input type="checkbox" name="urgent"> 긴급 현장 확인 요청</label>' +
      '<p id="salinity-hint" hidden>이 시연의 염수 경고는 계측값 없이 접수합니다. 현장 측정 확인 단계까지 표시됩니다.</p>' +
      '<p id="report-error" class="hold" role="alert"></p><button type="submit">신고 접수</button></form>');
  }

  function transition(action, role, context = {}) {
    state.report.status = risk.nextCaseStatus(state.report, action, role, context);
  }

  function platformView() {
    const report = state.report;
    const header = caseHeader(report);
    const triage = report.triage;
    const details = [
      ['접수 / 필요 마감', localTime(report.receivedAt) + ' / ' + localTime(report.requiredByAt)],
      ['배분 계획 / 버전', '100 m³ · PLAN-07'],
      ['긴급도 / 목표', triage ? triage.priority + ' · ' +
        (triage.priority === 'P0' ? '30분 안에 연락' : triage.priority === 'P1' ? '4시간 안에 임시 결정' : '24시간 안에 운영 결정') : '분류 대기']
    ];
    if (report.feasibility) details.push(['공급 여건', '수로 연결·펌프 가동 가능 · 검토한 공급 한도 ' +
      report.feasibility.confirmedSupplyLimitM3 + ' m³ · 이동 20분']);
    if (report.proposedAt) details.push(['원 일정 → 제안 일정', localTime(at('08:00')) + ' → ' + localTime(report.proposedAt)],
      ['재급수 사유', reason], ['근거', evidence]);
    const delay = report.type === 'DELIVERY_DELAY' && at('08:00') < report.receivedAt ? '승인 급수 지연 확인' : '접수 시각과 농업상 필요 마감 대조';
    const staff = {
      RECEIVED: ['Step 12 · 현장 협동조합 운영자', delay, 'triage', '접수·긴급도 분류'],
      TRIAGED: ['Step 12 · 현장 협동조합 운영자', '수로 연결, 펌프 가동, 수질을 확인합니다.', 'feasibility', '시설·공급 여건 확인'],
      FEASIBILITY_REVIEW: ['Step 13 · 펌프 운영자', '가용량과 이동시간을 확인하고 재급수를 검토합니다.', 'operator', '재급수 결정 기록'],
      OPERATOR_DECISION: ['Step 13 · 펌프 운영자', '합성 시나리오에서 제안한 재급수 시각은 12:00입니다.', 'propose', '일정 변경안 제출'],
      PLAN_CHANGE_PENDING: ['Step 14 · 플랫폼 운영자', '원 계획과 비교한 후 변경 시각을 게시합니다.', 'publish', '일정 변경 승인·게시'],
      PLAN_PUBLISHED: ['Step 15 · 펌프 운영자', '모의 계량 결과 100 m³, 가동 12:00–14:00을 연결합니다.', 'operation', '실제 급수 기록 연결'],
      DELIVERY_IN_PROGRESS: ['Step 15 · 제3자 현장관리자', '변경 일정, 급수량과 말단 도달 증빙을 대조합니다.', 'review-delivery', '독립 급수 이행 검증'],
      DELIVERY_REVIEW: ['Step 15 · 플랫폼 운영자', '승인 일정과 독립 확인 결과를 농민에게 알립니다.', 'notice', '농민에게 변경·급수 결과 고지']
    }[report.status];
    const saltCheck = report.type === 'SALINITY_WARNING' && triage?.salinityStatus === 'MEASUREMENT_REQUIRED';
    const update = report.planning && risk.getCaseCalendarOverlay(publishedPlan, [report], {
      [report.caseId]: { complianceStatus: report.compliance }
    }).weeks[0].rows[0];
    const schedule = update ? '<div class="card"><h3>게시된 관개 시간표</h3>' + line([
      ['원 일정', localTime(update.caseSchedule.originalDeliveryAt)],
      ['승인 변경 일정', localTime(update.caseSchedule.revisedDeliveryAt)],
      ['배분량', update.plannedM3 + ' m³']
    ]) + '</div>' : '';
    const next = report.noticeId ? '<p class="good">고지 발행 · ' + esc(report.noticeId) + '</p>' +
      actions(button('go-result', 'Step 16 · 농민 결과로')) : saltCheck ?
      '<p class="hold">현장 염도 확인 필요 · 급수 일정은 현장 측정 확인 후 검토합니다.</p>' :
      staff ? '<div class="card"><h3>' + staff[0] + '</h3><p>' + staff[1] + '</p>' +
        actions(button(staff[2], staff[3])) + '</div>' : '';
    return panel('플랫폼 운영 화면 · 역할별 처리 내역', 'Step 12–15. 사건 처리와 일정 게시',
      header + line(details) + schedule + next);
  }

  function resultView() {
    const report = state.report;
    const replyButtons = !report.reply ? actions(button('confirm-delivery', '급수 결과 확인'),
      button('dispute', '이의 제기', true)) : '';
    const closure = report.reply === 'CONFIRMED' && report.status !== 'CLOSED' ? actions(
      report.status === 'RESOLVED' ? button('close', '협동조합 · 사건 종료') : button('resolve', '제3자 · 해결 확인')
    ) : '';
    return panel('농민', 'Step 16. 변경 일정과 급수 결과 확인',
      caseHeader(report) + '<div class="card">' + line([
        ['변경 급수 시각', localTime(report.planning.revisedDeliveryAt)], ['변경 사유', report.planning.reason],
        ['실제 급수', report.operation.m3 + ' m³ · ' + localTime(report.operation.start) + ' → ' + localTime(report.operation.stop)],
        ['독립 검증', report.compliance === delivery.STATUS.O ? 'O · 이행 확인 · 말단 도달' : '확인 필요'],
        ['고지 번호', report.noticeId],
        ...(report.reply ? [['농가 회신', report.reply === 'CONFIRMED' ? '확인 완료' : '이의 제기 · 추가 확인 필요']] : [])
      ]) + '</div>' + replyButtons + closure +
      (report.status === 'CLOSED' ? '<p class="good">신고 접수부터 농민 확인과 사건 종료까지 완료했습니다.</p>' : '') +
      '<details><summary>같은 사건의 처리 이력</summary><ol>' +
      report.history.map(entry => '<li>' + esc(entry) + '</li>').join('') + '</ol></details>');
  }

  const views = { saving: savingView, proof: proofView, report: reportView, platform: platformView, result: resultView };
  function render(focus = false) {
    nav.innerHTML = scenes.map(([key, label]) =>
      '<button type="button" data-scene="' + key + '"' + (available(key) ? '' : ' disabled') +
      (key === state.scene ? ' aria-current="step"' : '') + '>' + label + '</button>').join('');
    app.innerHTML = views[state.scene]();
    if (focus) app.querySelector('h2').focus();
  }

  function go(scene) {
    if (available(scene)) state.scene = scene;
  }

  const operations = {
    example() { if (state.saving === 'initial') state.saving = 'example'; },
    comparison() { if (state.saving === 'example') state.saving = 'record'; },
    'request-verification'() { if (state.saving === 'record') state.saving = 'requested'; },
    'confirm-comparison'() { if (state.saving === 'requested') state.saving = 'confirmed'; },
    'verify-comparison'() {
      if (state.saving === 'confirmed' && benefit.canVerify({ ...measuredComparison, status: 'farmer_confirmed' })) state.saving = 'verified';
    },
    'go-proof': () => go('proof'),
    'review-A': () => reviewSample('A'),
    'review-B': () => reviewSample('B'),
    'go-report': () => go('report'),
    'go-platform': () => go('platform'),
    triage(report) {
      const result = risk.evaluateRiskCase({
        caseType: report.type, receivedAt: report.receivedAt, requiredByAt: report.requiredByAt,
        approvedDeliveryDelayed: report.type === 'DELIVERY_DELAY' && at('08:00') < report.receivedAt,
        emergencyFieldCheckRequested: report.urgent
      }, {}, { now: report.receivedAt });
      transition('TRIAGE', 'cooperative');
      report.triage = result;
      report.history.push('협동조합 · ' + result.priority + ' 분류');
    },
    feasibility(report) {
      const result = risk.evaluateSupplyFeasibility({
        requiredDeliveryM3: 100, approvedPlanM3: 100, verifiedAvailableM3: 120,
        verifiedPumpCapacityM3h: 60, availablePumpHoursBeforeDeadline: 2,
        connectionVerified: true, planVersionVerified: true, deadlineVerified: true,
        facilityStatus: 'AVAILABLE', waterQualityStatus: 'SAFE_VERIFIED', dataBasis: 'SYNTHETIC_REHEARSAL_EVIDENCE'
      });
      transition('FEASIBILITY', 'cooperative');
      report.feasibility = result;
      report.history.push('협동조합 · 시설과 수로 확인');
    },
    operator(report) {
      transition('OPERATOR_DECIDE', 'operator', { reason, evidence });
      report.history.push('펌프 운영자 · 재급수 결정 및 근거 저장');
    },
    propose(report) {
      transition('PLAN_PROPOSE', 'operator', { reason, evidence });
      report.proposedAt = at('12:00');
      report.history.push('펌프 운영자 · 12:00 변경안 제출');
    },
    publish(report) {
      transition('PLAN_PUBLISH', 'platform', { publishedByPlatform: true, priorPlanPreserved: true });
      report.planning = {
        weekStart: week, originalDeliveryAt: at('08:00'), revisedDeliveryAt: report.proposedAt,
        reason, approvedBy: 'DEMO-PLATFORM', publishedAt: at('09:00'), approvedPlanVersion: 7
      };
      report.history.push('플랫폼 운영자 · 12:00 일정 게시');
    },
    operation(report) {
      transition('OPERATION_START', 'operator');
      report.operation = { m3: 100, start: report.planning.revisedDeliveryAt, stop: at('14:00') };
      report.history.push('펌프 운영자 · 실제 급수 100 m³ 증빙 연결');
    },
    'review-delivery'(report) {
      const result = delivery.evaluateDeliveryCompliance({
        ...samples.A, approvedDeliveryStartAt: report.planning.revisedDeliveryAt,
        approvedDeliveryDeadlineAt: report.requiredByAt,
        actualDeliveredM3: report.operation.m3,
        actualPumpStartedAt: report.operation.start, actualPumpStoppedAt: report.operation.stop
      });
      transition('DELIVERY_REVIEW', 'manager', { deliveryComplianceStatus: result.complianceStatus });
      report.compliance = result.complianceStatus;
      report.history.push('제3자 현장관리자 · O 판정 및 말단 도달 확인');
    },
    notice(report) {
      report.noticeId = 'NOTICE-' + report.id;
      report.history.push('플랫폼 운영자 · 변경 일정과 급수 결과 고지');
    },
    'go-result': () => go('result'),
    'confirm-delivery'(report) {
      report.reply = 'CONFIRMED';
      report.history.push('농민 · 급수 결과 확인');
    },
    dispute(report) {
      report.reply = 'DISPUTED';
      report.history.push('농민 · 급수 결과에 이의 제기');
    },
    resolve(report) {
      transition('RESOLVE', 'manager', { deliveryComplianceStatus: report.compliance,
        disputeOpen: report.reply !== 'CONFIRMED', noticeIssued: Boolean(report.noticeId), outcomeEvidenceVerified: true });
      report.history.push('제3자 현장관리자 · 해결 확인');
    },
    close(report) {
      transition('CLOSE', 'cooperative', { noticeIssued: Boolean(report.noticeId),
        disputeOpen: report.reply !== 'CONFIRMED', deliveryReviewComplete: report.compliance === delivery.STATUS.O });
      report.history.push('협동조합 · 사건 종료');
    }
  };

  function reviewSample(id) {
    if (!state.reviewed.includes(id)) state.reviewed.push(id);
  }

  app.addEventListener('click', event => {
    const control = event.target.closest('[data-action]');
    if (!control) return;
    operations[control.dataset.action](state.report);
    persist();
    render(true);
    status.textContent = control.textContent + ' 완료';
  });

  app.addEventListener('change', event => {
    if (event.target.name === 'type') document.querySelector('#salinity-hint').hidden = event.target.value !== 'SALINITY_WARNING';
  });

  app.addEventListener('submit', event => {
    if (event.target.id !== 'report-form') return;
    event.preventDefault();
    const fields = new FormData(event.target);
    const requestedAt = at(fields.get('requested'));
    const requiredByAt = at(fields.get('required'));
    const note = fields.get('note').trim();
    if (requestedAt > requiredByAt || fields.get('required') < '14:00' || note.length < 5) {
      app.querySelector('#report-error').textContent =
        '현장 내용을 5자 이상 적고, 희망 시각 이후이면서 14:00 이후인 마감 시각을 지정하세요.';
      return;
    }
    const token = crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, '0').toUpperCase();
    const id = 'DEMO-' + token;
    state.report = {
      id, caseId: id, status: 'RECEIVED', farmId: farm, type: fields.get('type'),
      linked: Boolean(fields.get('reference')), requestedAt, requiredByAt, note,
      receivedAt: at('08:30'), urgent: fields.has('urgent'), fieldSalinity: null,
      history: ['농민 · ' + reportTypes[fields.get('type')] + ' 신고 접수']
    };
    persist();
    render(true);
    status.textContent = '신고 접수번호 ' + id;
  });

  nav.addEventListener('click', event => {
    const control = event.target.closest('[data-scene]');
    if (!control) return;
    go(control.dataset.scene);
    persist();
    render(true);
  });

  document.querySelector('#restart').addEventListener('click', () => resetDialog.showModal());
  document.querySelector('#cancel-reset').addEventListener('click', () => resetDialog.close());
  document.querySelector('#confirm-reset').addEventListener('click', () => {
    state = fresh();
    persist();
    resetDialog.close();
    render(true);
    status.textContent = '발표 시연을 처음부터 시작합니다.';
  });

  readState();
  try {
    if (!available(state.scene)) state.scene = 'saving';
    render();
  } catch (_) {
    state = fresh();
    persist();
    render();
  }
})();
