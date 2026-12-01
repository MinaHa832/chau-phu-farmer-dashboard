'use strict';
const assert = require('node:assert/strict');
const { startServer } = require('./helpers/shared-server.cjs');

// The browser uses the app's HTML, HTTP handlers, and PostgreSQL migrations.
// Only the external Auth provider is simulated. This fixture has no live data.
async function rehearseWorkflow(browser) {
  const fixture = await startServer(0, { extended: true });
  const contexts = [];
  const errors = [];
  const farm = 'DEMO-RMU-01-A';
  const secondFarm = 'DEMO-RMU-01-B';
  const reviewWeek = '2026-11-23';
  const caseWeek = '2026-11-30';
  const seasonId = 'REHEARSAL-2026';
  const caseDescription = '모의 시연에서 승인 일정에 따른 급수가 지연되었습니다.';

  const navigate = (page, name) => page.locator('a[data-portal-page="' + name + '"]:visible').first().click();
  const request = async (page, url, data) => {
    const response = data
      ? await page.request.post(fixture.url + url, {
          data,
          headers: { Origin: fixture.url, 'X-Mekong-Request': '1' }
        })
      : await page.request.get(fixture.url + url);
    const body = await response.json();
    assert.ok(response.ok(), url + ' ' + JSON.stringify(body));
    return body;
  };
  const shared = (page, action, data) => request(page, '/api/shared', { action, data, expectedVersion: 0 });
  const actionResponse = async (page, path, action, click) => {
    const [response] = await Promise.all([
      page.waitForResponse(res => new URL(res.url()).pathname === path &&
        res.request().method() === 'POST' && res.request().postDataJSON().action === action),
      click()
    ]);
    const body = await response.json();
    assert.ok(response.ok(), action + ' ' + JSON.stringify(body));
    return body;
  };
  async function login(role, user) {
    const context = await browser.newContext({ timezoneId: 'UTC', viewport: { width: 1280, height: 900 } });
    contexts.push(context);
    await context.route('**/*', route => new URL(route.request().url()).origin === fixture.url
      ? route.continue() : route.abort());
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(role + ': ' + error.message));
    await page.goto(fixture.url + '/?mode=live', { waitUntil: 'domcontentloaded' });
    await page.locator('#cloudGate [data-cloud-stage="' + (role === 'farmer' ? 'farmer' : 'operations') + '"]').click();
    if (role !== 'farmer') await page.locator('#cloudGate [data-cloud-request-role="' + role + '"]').click();
    const form = page.locator('#cloudAuthForm');
    await form.locator('[name="email"]').fill(user + '@example.test');
    await form.locator('[name="password"]').fill('test-password-123');
    await form.locator('[type="submit"]').click();
    await page.locator('body[data-portal-role="' + role + '"][data-cloud-gate="false"]').waitFor();
    return page;
  }
  async function currentCase(page, caseId, view = 'requests') {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await navigate(page, view);
    const selector = '[data-risk-card="' + caseId + '"]:visible';
    const card = page.locator(selector).first();
    await card.waitFor();
    return card;
  }
  async function caseAction(page, card, action, reason = '모의 시연 현장 및 운영대장 확인') {
    await card.locator('[data-risk-reason]').fill(reason);
    return actionResponse(page, '/api/cases', action, () =>
      card.locator('[data-risk-action="' + action + '"]').click());
  }
  async function delivery(page, action, weekStart, farmId, fields) {
    const { records } = await request(page, '/api/delivery');
    const record = records.find(r => r.farmId === farmId && r.weekStart === weekStart);
    return request(page, '/api/delivery', {
      action, expectedVersion: record?._version || 0, data: { weekStart, farmId, ...fields }
    });
  }
  async function recordSupply(operator, platform, weekStart, farmId, actualM3) {
    await shared(operator, 'operation.upsert', {
      id: weekStart + '|' + farmId, weekStart, farmId, plannedM3: 100, requestM3: 100,
      actualM3, status: actualM3 === 100 ? 'complete' : 'partial', note: 'Synthetic meter observation'
    });
    await delivery(operator, 'delivery.operation.record', weekStart, farmId, {
      actualPumpStartedAt: weekStart + 'T10:00:00Z', actualPumpStoppedAt: weekStart + 'T12:00:00Z',
      measurementBasis: 'meter', deliveryEvidenceIds: ['SYNTHETIC-METER-' + farmId]
    });
    await delivery(platform, 'delivery.platform.review', weekStart, farmId, {
      status: actualM3 === 100 ? 'MATCH_CONFIRMED' : 'MISMATCH_CONFIRMED', evidence: 'Synthetic meter and plan comparison'
    });
  }
  async function checkDelivery(manager, weekStart, farmId, arrival, expected) {
    await manager.reload({ waitUntil: 'domcontentloaded' });
    await navigate(manager, 'reports');
    const card = manager.locator('#workflowDeliveryPanel [data-delivery-record]').filter({
      has: manager.getByRole('heading', { level: 3, name: farmId + ' · ' + weekStart, exact: true })
    });
    const form = card.locator('[data-delivery-action="delivery.manager.review"]');
    await form.locator('[name="status"]').selectOption('VERIFIED');
    await form.locator('[name="fieldArrivalStatus"]').selectOption(arrival);
    await form.locator('[name="materialDisputeStatus"]').selectOption('CLEAR');
    await form.locator('[name="evidence"]').fill('Synthetic independent field record');
    const { records } = await actionResponse(manager, '/api/delivery', 'delivery.manager.review', () =>
      form.getByRole('button').click());
    const record = records.find(r => r.farmId === farmId && r.weekStart === weekStart);
    assert.equal(record.complianceStatus, expected);
    await card.getByText(expected === 'COMPLIANT' ? '이행 확인' : '불이행 확인', { exact: true }).waitFor();
    return record;
  }

  try {
    const operator = await login('operator', 'operator');
    const farmer = await login('farmer', 'farmer');
    const manager = await login('manager', 'independent');
    const cooperative = await login('cooperative', 'cooperative');
    const platform = await login('platform', 'manager');

    await navigate(operator, 'benefits');
    const comparisonPanel = operator.locator('details.benefit-advanced').filter({
      has: operator.locator('#benefitForm')
    });
    if (!await comparisonPanel.evaluate(details => details.open)) {
      await comparisonPanel.locator('summary').click();
    }
    await operator.locator('#benefitLoadDemo').click();
    assert.equal(await operator.locator('#benefitPreviewWater').innerText(), '1,500 m³');
    assert.equal(await operator.locator('#benefitPreviewElectricity').innerText(), '1,200,000 VND');
    assert.equal(await operator.locator('#benefitPreviewFuel').innerText(), '0 VND');
    assert.equal(await operator.locator('#benefitPreviewNet').innerText(), '900,000 VND');
    assert.equal(await operator.locator('#benefitBaselineWater').inputValue(), '');
    assert.ok(!(await request(operator, '/api/shared')).items.some(item => item.kind === 'records'));

    const benefitLabel = '모의 시연 비교 계측기록';
    const comparison = {
      benefitCycleLabel: benefitLabel, benefitServiceArea: '모의 공동펌프',
      benefitBaselineStart: '2026-01-01', benefitBaselineEnd: '2026-01-07',
      benefitCurrentStart: '2026-02-01', benefitCurrentEnd: '2026-02-07',
      benefitBaselineWater: '500', benefitActualWater: '400',
      benefitBaselineEvidence: 'TEST-METER-BEFORE', benefitActualEvidence: 'TEST-METER-AFTER'
    };
    const comparisonRmu = operator.locator('#benefitRmu');
    if (await comparisonRmu.isEnabled()) await comparisonRmu.selectOption('RMU-01');
    assert.equal(await comparisonRmu.inputValue(), 'RMU-01');
    for (const [id, value] of Object.entries(comparison)) await operator.locator('#' + id).fill(value);
    await operator.locator('#benefitMeasureBasis').selectOption('meter');
    await operator.locator('#benefitDeliveryQuality').selectOption('adequate');
    for (const id of ['Scope', 'Crop', 'Weather']) await operator.locator('#benefitCheck' + id).check();
    assert.equal(await operator.locator('#benefitPreviewWater').innerText(), '100 m³');
    const saved = await actionResponse(operator, '/api/shared', 'benefit.create', () =>
      operator.locator('#benefitForm [type="submit"]').click());
    const record = saved.items.find(item => item.data.cycleLabel === benefitLabel).data;
    assert.equal(record.status, 'awaiting_farmer');
    await farmer.reload({ waitUntil: 'domcontentloaded' });
    await navigate(farmer, 'benefits');
    const confirmed = await actionResponse(farmer, '/api/shared', 'benefit.confirm', () =>
      farmer.locator('[data-farmer-action="confirm"][data-id="' + record.id + '"]').click());
    assert.equal(confirmed.items.find(item => item.data.id === record.id).data.status, 'farmer_confirmed');
    await manager.reload({ waitUntil: 'domcontentloaded' });
    await navigate(manager, 'benefits');
    const reviewed = await actionResponse(manager, '/api/shared', 'benefit.review', () =>
      manager.locator('[data-review-action="verify"][data-id="' + record.id + '"]').click());
    assert.equal(reviewed.items.find(item => item.data.id === record.id).data.status, 'verified');
    console.log('REHEARSAL STEP 9 example and three-role comparison verified');

    const planRow = (farmId, weekStart) => ({
      farmId, rmu: 'RMU-01', requestM3: 100, plannedM3: 100, requiredDeliveryM3: 100,
      approvedDeliveryStartAt: weekStart + 'T08:00:00Z',
      approvedDeliveryDeadlineAt: weekStart + 'T18:00:00Z', deadlineBasis: 'COMPLETION'
    });
    const original = await shared(platform, 'planning.publish', {
      seasonId, calendarStart: reviewWeek, plan: { weeks: [
        { index: 1, startDate: reviewWeek, rows: [planRow(farm, reviewWeek), planRow(secondFarm, reviewWeek)] },
        { index: 2, startDate: caseWeek, rows: [planRow(farm, caseWeek)] }
      ] }
    });
    await recordSupply(operator, platform, reviewWeek, farm, 100);
    await recordSupply(operator, platform, reviewWeek, secondFarm, 60);
    assert.equal((await checkDelivery(manager, reviewWeek, farm, 'ARRIVED', 'COMPLIANT')).actualM3, 100);
    assert.equal((await checkDelivery(manager, reviewWeek, secondFarm, 'NOT_ARRIVED', 'NON_COMPLIANT')).actualM3, 60);
    const notApproved = await cooperative.request.post(fixture.url + '/api/delivery', {
      data: { action: 'delivery.cooperative.review', expectedVersion: 0,
        data: { seasonId, serviceAreaId: 'RMU-01', evidence: 'Synthetic seasonal review' } },
      headers: { Origin: fixture.url, 'X-Mekong-Request': '1' }
    });
    assert.equal((await notApproved.json()).error, 'DELIVERY_REVIEW_REQUIRED');
    assert.equal((await request(platform, '/api/workflow')).settlementPayable, false);
    console.log('REHEARSAL STEP 10 independent 100/100 O, 60/100 X, settlement held');

    await navigate(farmer, 'requests');
    const form = farmer.locator('#riskCaseNewForm');
    await form.locator('[name="caseType"]').selectOption('DELIVERY_DELAY');
    await form.locator('[name="requestedDeliveryAt"]').fill(caseWeek + 'T08:00');
    await form.locator('[name="requiredByAt"]').fill(caseWeek + 'T17:00');
    await form.locator('[name="description"]').fill(caseDescription);
    const submitted = await actionResponse(farmer, '/api/cases', 'case.create', () =>
      form.locator('[type="submit"]').click());
    const { caseId, receivedAt } = submitted.cases.find(c => c.description === caseDescription);
    assert.ok(caseId && receivedAt);
    console.log('REHEARSAL STEP 11 farmer case submitted');

    let card = await currentCase(cooperative, caseId);
    await card.locator('[data-risk-approved-delay]').check();
    const triage = await caseAction(cooperative, card, 'case.triage');
    assert.equal(triage.cases[0].priority, 'P1');
    await card.locator('[name="connectionStatus"]').selectOption('CONNECTED');
    await card.locator('[name="facilityStatus"]').selectOption('AVAILABLE');
    const feasibility = await caseAction(cooperative, card, 'case.feasibility');
    assert.equal(feasibility.cases[0].feasibility.connectionStatus, 'CONNECTED');
    console.log('REHEARSAL STEP 12 cooperative triaged and recorded field checks');

    card = await currentCase(operator, caseId);
    await card.locator('[data-risk-decision]').selectOption('REDELIVERY');
    await card.locator('[data-risk-time]').fill(caseWeek + 'T10:00');
    await card.locator('[data-risk-evidence]').fill('모의 증빙 T-01 · 펌프 정상 · 수로 연결 · 100m³ · 이동 20분 · 시한 내 도달 가능');
    const decision = await caseAction(operator, card, 'case.operator.decide');
    assert.match(decision.cases[0].operatorDecision.evidence, /모의 증빙 T-01/);
    await caseAction(operator, card, 'case.operator.propose');
    console.log('REHEARSAL STEP 13 operator recorded decision and proposed a revised time');

    card = await currentCase(platform, caseId);
    await card.getByText('변경 제안 일정', { exact: true }).waitFor();
    await caseAction(platform, card, 'case.platform.publish', '모의 재급수 변경 일정 승인');
    await navigate(platform, 'schedule');
    const schedule = platform.locator('#workflowCalendar tr').filter({ hasText: caseWeek + 'T10:00' });
    await schedule.waitFor();
    assert.match(await schedule.innerText(), new RegExp(farm));
    assert.deepEqual((await request(platform, '/api/shared')).planning, original.planning);
    console.log('REHEARSAL STEP 14 platform compared and published the case schedule');

    await recordSupply(operator, platform, caseWeek, farm, 100);
    card = await currentCase(operator, caseId);
    await caseAction(operator, card, 'case.operation.link');
    await checkDelivery(manager, caseWeek, farm, 'ARRIVED', 'COMPLIANT');
    card = await currentCase(manager, caseId, 'reports');
    await caseAction(manager, card, 'case.manager.review');
    card = await currentCase(cooperative, caseId);
    await caseAction(cooperative, card, 'case.notice.issue');
    console.log('REHEARSAL STEP 15 existing delivery linked, independently reviewed, and notified');

    card = await currentCase(farmer, caseId);
    assert.match(await card.innerText(), /게시된 변경 일정[\s\S]*이행 확인/);
    const reply = await caseAction(farmer, card, 'case.farmer.confirm', '모의 급수 결과와 변경 일정을 확인했습니다');
    assert.equal(reply.cases[0].farmerReply.status, 'CONFIRMED');
    card = await currentCase(manager, caseId, 'reports');
    await caseAction(manager, card, 'case.manager.resolve');
    card = await currentCase(cooperative, caseId);
    await caseAction(cooperative, card, 'case.cooperative.close');
    card = await currentCase(farmer, caseId);
    assert.equal((await request(farmer, '/api/cases')).cases[0].status, 'CLOSED');
    await card.getByText('농가 확인 완료', { exact: false }).waitFor();
    assert.deepEqual(errors, []);
    console.log('REHEARSAL STEP 16 farmer viewed the same case, confirmed receipt, and saw closure');
  } finally {
    await Promise.all(contexts.map(context => context.close()));
    await fixture.close();
  }
}

module.exports = { rehearseWorkflow };
