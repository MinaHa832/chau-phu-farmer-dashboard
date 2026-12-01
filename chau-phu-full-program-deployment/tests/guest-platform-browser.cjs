'use strict';
const assert = require('node:assert/strict');

async function testGuestPlatform(browser, base) {
  const context = await browser.newContext({ timezoneId: 'Asia/Ho_Chi_Minh', viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  const protectedRequests = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('request', req => {
    if (/^\/api\/(?:session|shared|cases|delivery|workflow)$/.test(new URL(req.url()).pathname)) {
      protectedRequests.push(req.url());
    }
  });
  await context.route('**/*', route => new URL(route.request().url()).origin === new URL(base).origin
    ? route.continue() : route.abort());

  const nav = name => page.locator('a[data-portal-page="' + name + '"]:visible').first().click();
  const snapshot = path => page.evaluate(path => window.MekongCloud.requestGuest(path), path);
  const wait = (path, field, id, status) => page.waitForFunction(async ({ path, field, id, status }) => {
    const result = await window.MekongCloud.requestGuest(path);
    return result[field].some(row => (row.caseId === id || row.id === id || row.data?.id === id) &&
      [row.status, row.complianceStatus, row.data?.status, row.farmerReply?.status].includes(status));
  }, { path, field, id, status });
  async function role(name) {
    if (await page.locator('#cloudLogout').isVisible()) await page.locator('#cloudLogout').click();
    await page.locator('#cloudGate [data-cloud-stage="' + (name === 'farmer' ? 'farmer' : 'operations') + '"]').click();
    if (name !== 'farmer') await page.locator('#cloudGate [data-cloud-request-role="' + name + '"]').click();
    await page.locator('#cloudDemoForm [type="submit"]').click();
    const active = page.locator('body[data-portal-role="' + name + '"][data-cloud-gate="false"]');
    try { await active.waitFor({ timeout: 60000 }); }
    catch (error) {
      console.log('GUEST_ROLE_DIAGNOSTICS', name, errors, await page.locator('#cloudGate').innerText());
      throw error;
    }
  }
  const field = (locator, name) => locator.locator('[name="' + name + '"]');
  const delivery = (farm, week) => page.locator('#workflowDeliveryPanel [data-delivery-record]').filter({
    has: page.getByRole('heading', { level: 3, name: farm + ' · ' + week, exact: true })
  });
  async function verify(farm, week, arrival, expected) {
    const record = delivery(farm, week);
    const form = record.locator('[data-delivery-action="delivery.manager.review"]');
    await field(form, 'status').selectOption('VERIFIED');
    await field(form, 'fieldArrivalStatus').selectOption(arrival);
    await field(form, 'materialDisputeStatus').selectOption('CLEAR');
    await field(form, 'evidence').fill('게스트 검토용 합성 계량 증빙');
    await form.getByRole('button').click();
    await record.getByText(expected === 'COMPLIANT' ? '이행 확인' : '불이행 확인', { exact: true }).waitFor();
  }
  const card = id => page.locator('[data-risk-card="' + id + '"]:visible').first();
  async function advance(id, action, expected) {
    const current = card(id);
    await current.locator('[data-risk-reason]').fill('브라우저 작업공간용 검토 근거와 현장 기록');
    await current.locator('[data-risk-action="' + action + '"]').click();
    if (expected) await wait('/api/cases', 'cases', id, expected);
  }

  try {
    await page.goto(new URL('?mode=guest', base).href, { waitUntil: 'domcontentloaded' });
    await role('operator');
    const seed = await snapshot('/api/shared');
    const [review, current] = seed.planning.plan.weeks;
    const farm = 'DEMO-RMU-01-A';
    assert.equal(seed.profile.guest, true);
    assert.equal(await page.locator('.sidebar-bottom').getByText('현장 운영 판단에는 사용 금지').count(), 0);

    await nav('benefits');
    const comparison = page.locator('details.benefit-advanced').filter({ has: page.locator('#benefitForm') });
    if (!await comparison.evaluate(element => element.open)) await comparison.locator('summary').click();
    await page.locator('#benefitLoadDemo').click();
    assert.equal(await page.locator('#benefitPreviewNet').textContent(), '900,000 VND');
    const values = {
      benefitCycleLabel: '브라우저 비교 기록', benefitServiceArea: 'RMU-01 공동펌프',
      benefitBaselineStart: '2026-01-01', benefitBaselineEnd: '2026-01-07',
      benefitCurrentStart: '2026-02-01', benefitCurrentEnd: '2026-02-07',
      benefitBaselineWater: '500', benefitActualWater: '400',
      benefitBaselineEvidence: 'GUEST-METER-BEFORE', benefitActualEvidence: 'GUEST-METER-AFTER'
    };
    for (const [id, text] of Object.entries(values)) await page.locator('#' + id).fill(text);
    await page.locator('#benefitMeasureBasis').selectOption('meter');
    await page.locator('#benefitDeliveryQuality').selectOption('adequate');
    for (const id of ['Scope', 'Crop', 'Weather']) await page.locator('#benefitCheck' + id).check();
    await page.locator('#benefitForm [type="submit"]').click();
    await page.waitForFunction(async () => (await window.MekongCloud.requestGuest('/api/shared')).items
      .some(item => item.data?.cycleLabel === '브라우저 비교 기록'));
    const record = (await snapshot('/api/shared')).items.find(item => item.data?.cycleLabel === '브라우저 비교 기록').data;
    await role('farmer');
    await nav('benefits');
    await page.locator('[data-farmer-action="confirm"][data-id="' + record.id + '"]').click();
    await wait('/api/shared', 'items', record.id, 'farmer_confirmed');
    await role('manager');
    await nav('benefits');
    await page.locator('[data-review-action="verify"][data-id="' + record.id + '"]').click();
    await wait('/api/shared', 'items', record.id, 'verified');
    console.log('GUEST_PLATFORM_STEP_9 verified comparison in existing role pages');

    await nav('reports');
    await verify(farm, review.startDate, 'ARRIVED', 'COMPLIANT');
    await verify('DEMO-RMU-01-B', review.startDate, 'NOT_ARRIVED', 'NON_COMPLIANT');
    await nav('benefits');
    await page.locator('#workflowBenefitGate [data-bonus-area="RMU-01"]').getByText('성과보수 보류', { exact: false }).waitFor();
    console.log('GUEST_PLATFORM_STEP_10 O/X and bonus hold in existing reports and benefits');

    await role('farmer');
    await nav('requests');
    const form = page.locator('#riskCaseNewForm');
    assert.match(await form.getAttribute('class'), /benefit-request-form/);
    assert.match(await field(form, 'caseType').locator('..').getAttribute('class'), /benefit-field/);
    await field(form, 'caseType').selectOption('DELIVERY_DELAY');
    await field(form, 'linkedRequestId').selectOption('REQ-100');
    await field(form, 'requestedDeliveryAt').fill(current.startDate + 'T08:00');
    await field(form, 'requiredByAt').fill(current.startDate + 'T17:00');
    await field(form, 'description').fill('승인 일정의 급수가 지연되었습니다.');
    await form.locator('[type="submit"]').click();
    await page.locator('[data-risk-card]:visible').first().waitFor();
    const id = (await snapshot('/api/cases')).cases[0].caseId;
    await role('cooperative');
    await nav('requests');
    const triageCard = card(id);
    await triageCard.locator('[data-risk-approved-delay]').check();
    await triageCard.locator('[data-risk-reason]').fill('확인');
    await triageCard.locator('[data-risk-action="case.triage"]').click();
    await triageCard.locator('[data-risk-cooperative-error]').filter({ hasText: '증빙을 5자 이상 입력해 주세요.' }).waitFor();
    assert.equal(await triageCard.locator('[data-risk-approved-delay]').isChecked(), true);
    await advance(id, 'case.triage', 'TRIAGED');
    const facilityCard = card(id);
    await field(facilityCard, 'connectionStatus').selectOption('CONNECTED');
    await field(facilityCard, 'facilityStatus').selectOption('AVAILABLE');
    const note = facilityCard.locator('[data-risk-reason]');
    await note.fill('확인');
    await facilityCard.locator('[data-risk-action="case.feasibility"]').click();
    await facilityCard.locator('[data-risk-cooperative-error]').filter({ hasText: '증빙을 5자 이상 입력해 주세요.' }).waitFor();
    assert.equal(await note.inputValue(), '확인');
    assert.equal(await field(facilityCard, 'connectionStatus').inputValue(), 'CONNECTED');
    assert.equal(await field(facilityCard, 'facilityStatus').inputValue(), 'AVAILABLE');
    await advance(id, 'case.feasibility', 'FEASIBILITY_REVIEW');
    await facilityCard.locator('.risk-handoff').filter({ hasText: /저장 완료.*펌프 운영자/ }).waitFor();
    await role('operator');
    await nav('requests');
    await card(id).locator('[data-risk-action="case.operator.decide"]').waitFor();
    console.log('GUEST_PLATFORM_STEP_12 short evidence feedback, retained input and pump-operator handoff');

    await card(id).locator('[data-risk-decision]').selectOption('REDELIVERY');
    await card(id).locator('[data-risk-time]').fill(current.startDate + 'T10:00');
    await card(id).locator('[data-risk-evidence]').fill('연결 수로 확인, 공급 가능량 100m³');
    await advance(id, 'case.operator.decide', 'OPERATOR_DECISION');
    await advance(id, 'case.operator.propose', 'PLAN_CHANGE_PENDING');
    await role('platform');
    await nav('requests');
    const originalPlan = (await snapshot('/api/shared')).planning.plan;
    const approval = card(id).locator('[data-risk-platform-publish]');
    await approval.getByLabel('변경 일정 승인 근거').fill('확인');
    await approval.getByRole('button', { name: '일정 변경 승인·게시' }).click();
    await approval.getByRole('alert').filter({ hasText: '증빙을 5자 이상 입력해 주세요.' }).waitFor();
    await advance(id, 'case.platform.publish', 'PLAN_PUBLISHED');
    await page.locator('#page-portal-schedule.active #portalScheduleTable table').waitFor();
    const approvedRow = page.locator('#workflowCalendar [data-calendar-case="' + id + '"]');
    await approvedRow.waitFor({ timeout: 10000 });
    const expected = (await snapshot('/api/cases')).cases.find(row => row.caseId === id).planning;
    const displayed = await approvedRow.locator('td').allTextContents();
    assert.equal(displayed[0], id);
    assert.equal(await approvedRow.locator('td').nth(3).locator('time').getAttribute('datetime'), expected.originalDeliveryAt);
    assert.equal(await approvedRow.locator('td').nth(4).locator('time').getAttribute('datetime'), expected.revisedDeliveryAt);
    assert.match(displayed[4], /10:00.*GMT\+7/);
    assert.equal(await page.locator('#portalScheduleContent').evaluate(node => node.firstElementChild.id), 'workflowCalendar');
    await nav('requests');
    await card(id).getByRole('link', { name: '전체 관개 시간표 보기' }).click();
    await approvedRow.waitFor();
    assert.deepEqual((await snapshot('/api/shared')).planning.plan, originalPlan);
    console.log('GUEST_PLATFORM_STEPS_11_14 approval opens the existing timetable with the same case and revised time');

    await role('operator');
    await nav('requests');
    await page.locator('#benefitOpsWeek').selectOption('2');
    const key = current.startDate + '|' + farm;
    const operation = page.locator('[data-operation-card="' + key + '"]');
    await operation.locator('[data-op-actual]').fill('100');
    await operation.locator('[data-op-status]').selectOption('complete');
    await operation.locator('[data-operation-save]').click();
    const evidence = page.locator('[data-delivery-action="delivery.operation.record"]');
    await field(evidence, 'operationKey').selectOption(key);
    await field(evidence, 'actualPumpStartedAt').fill(current.startDate + 'T10:00');
    await field(evidence, 'actualPumpStoppedAt').fill(current.startDate + 'T12:00');
    await field(evidence, 'evidence').fill('GUEST-CASE-METER-01');
    await evidence.getByRole('button').click();
    await delivery(farm, current.startDate).waitFor();
    await advance(id, 'case.operation.link', 'DELIVERY_IN_PROGRESS');
    await role('platform');
    await nav('requests');
    const reviewForm = delivery(farm, current.startDate).locator('[data-delivery-action="delivery.platform.review"]');
    await field(reviewForm, 'status').selectOption('MATCH_CONFIRMED');
    await field(reviewForm, 'evidence').fill('게시한 시간과 계량 증빙을 대조했습니다.');
    await reviewForm.getByRole('button').click();
    await delivery(farm, current.startDate).getByText(/계획과 기록 일치 확인/).first().waitFor();
    await role('manager');
    await nav('reports');
    await verify(farm, current.startDate, 'ARRIVED', 'COMPLIANT');
    await advance(id, 'case.manager.review', 'DELIVERY_REVIEW');
    await role('cooperative');
    await nav('requests');
    await advance(id, 'case.notice.issue');
    await card(id).getByText(/고지/).filter({ hasText: /app|앱/ }).first().waitFor();
    await role('farmer');
    await nav('requests');
    await advance(id, 'case.farmer.confirm', 'CONFIRMED');
    await role('manager');
    await nav('reports');
    await advance(id, 'case.manager.resolve', 'RESOLVED');
    await role('cooperative');
    await nav('requests');
    await advance(id, 'case.cooperative.close', 'CLOSED');
    await role('farmer');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await nav('requests');
    assert.equal((await snapshot('/api/cases')).cases.find(row => row.caseId === id).status, 'CLOSED');
    assert.match(await card(id).innerText(), /농가 확인 완료/);
    assert.match(await card(id).getAttribute('class'), /benefit-request-card/);
    console.log('GUEST_PLATFORM_STEPS_15_16 verified, notified, confirmed and closed with no protected requests');

    const repeatDescription = '같은 농가와 주차에 추가로 접수한 급수 지연입니다.';
    await field(form, 'caseType').selectOption('DELIVERY_DELAY');
    await field(form, 'linkedRequestId').selectOption('');
    await field(form, 'requestedDeliveryAt').fill(current.startDate + 'T08:00');
    await field(form, 'requiredByAt').fill(current.startDate + 'T17:00');
    await field(form, 'description').fill(repeatDescription);
    await form.locator('[type="submit"]').click();
    const repeatCard = page.locator('[data-risk-card]').filter({ hasText: repeatDescription });
    await repeatCard.waitFor();
    const repeatId = await repeatCard.getAttribute('data-risk-card');
    await role('cooperative');
    await nav('requests');
    await card(repeatId).locator('[data-risk-approved-delay]').check();
    await advance(repeatId, 'case.triage', 'TRIAGED');
    await advance(repeatId, 'case.feasibility', 'FEASIBILITY_REVIEW');
    await role('operator');
    await nav('requests');
    await card(repeatId).locator('[data-risk-decision]').selectOption('RESCHEDULE');
    await card(repeatId).locator('[data-risk-time]').fill(current.startDate + 'T12:00');
    await card(repeatId).locator('[data-risk-evidence]').fill('공급 가능 시각과 연결 수로 확인');
    await advance(repeatId, 'case.operator.decide', 'OPERATOR_DECISION');
    await advance(repeatId, 'case.operator.propose', 'PLAN_CHANGE_PENDING');
    await role('platform');
    await nav('requests');
    await advance(repeatId, 'case.platform.publish', 'PLAN_PUBLISHED');
    await page.locator('#page-portal-schedule.active #portalScheduleTable table').waitFor();
    const repeatRow = page.locator('#workflowCalendar [data-calendar-case="' + repeatId + '"]');
    await repeatRow.waitFor();
    const secondTime = repeatRow.locator('td').nth(4).locator('time');
    assert.equal(new Date(await secondTime.getAttribute('datetime')).toISOString(), current.startDate + 'T05:00:00.000Z');
    assert.match(await secondTime.textContent(), /12:00.*GMT\+7/);
    assert.equal(await page.locator('#workflowCalendar [data-calendar-case]').first().getAttribute('data-calendar-case'), repeatId);
    await approvedRow.waitFor();
    assert.deepEqual((await snapshot('/api/shared')).planning.plan, originalPlan);
    console.log('GUEST_PLATFORM_STEP_14 same farm and week show both case IDs and focus the newly approved time');

    await role('farmer');
    await nav('requests');

    const urgentDescription = '염수 의심으로 긴급 현장 확인이 필요합니다.';
    await field(form, 'caseType').selectOption('SALINITY_WARNING');
    await field(form, 'description').fill(urgentDescription);
    await field(form, 'emergencyFieldCheckRequested').check();
    await form.locator('[type="submit"]').click();
    const urgentCard = page.locator('[data-risk-card]').filter({ hasText: urgentDescription });
    await urgentCard.waitFor();
    const urgentId = await urgentCard.getAttribute('data-risk-card');
    await role('cooperative');
    await nav('requests');
    await advance(urgentId, 'case.triage', 'TRIAGED');
    const urgentCase = (await snapshot('/api/cases')).cases.find(row => row.caseId === urgentId);
    assert.equal(urgentCase.priority, 'P0');
    assert.deepEqual(urgentCase.responseDeadline.milestones.map(item => item.milestone), ['ACKNOWLEDGEMENT']);
    await field(card(urgentId), 'connectionStatus').selectOption('CONNECTED');
    await field(card(urgentId), 'facilityStatus').selectOption('AVAILABLE');
    await advance(urgentId, 'case.feasibility', 'FEASIBILITY_REVIEW');
    assert.deepEqual(protectedRequests, []);
    assert.deepEqual(errors, []);
    console.log('GUEST_PLATFORM_STEP_12 urgent P0 priority saved and facility controls available');
  } finally {
    await context.close();
  }
}

module.exports = { testGuestPlatform };
