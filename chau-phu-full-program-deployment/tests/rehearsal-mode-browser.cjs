'use strict';
const assert = require('node:assert/strict');

async function testAccountFreeRehearsal(browser, base) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const errors = [];
  const apiCalls = [];
  try {
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => {
      if (new URL(request.url()).pathname.startsWith('/api/')) apiCalls.push(request.url());
    });
    await page.goto(new URL('rehearsal.html', base).href);
    const app = page.locator('#rehearsal-app');
    const click = name => app.getByRole('button', { name, exact: true }).click();
    const text = pattern => app.getByText(pattern).first().waitFor();
    const assertCase = async id => assert.equal(await app.locator('.case-head strong').textContent(), id);

    assert.equal(await page.getByRole('button', { name: '16 · 농민 확인' }).isDisabled(), true);
    await click('예시 시나리오 불러오기');
    await text('1,500 m³ (15%)');
    await text('1,200,000 VND');
    await text('0 VND');
    await text('900,000 VND');
    for (const label of ['새 비교 기록 불러오기', '농가 확인 요청으로 저장', '농민 · 비교 기록 사실 확인',
      '제3자 · 근거 확인 완료', 'Step 10 · 급수 이행으로']) await click(label);
    await click('사례 A 독립 검증');
    await text('O · 이행 확인');
    await click('사례 B 독립 검증');
    await text(/X · 불이행 확인/);
    await text(/성과보수 보류/);
    await click('Step 11 · 농민 신고로');
    await click('신고 접수');
    const id = await app.locator('.case-head strong').textContent();
    assert.match(id, /^DEMO-[0-9A-F]{8}$/);
    await click('Step 12–15 · 플랫폼으로');
    await assertCase(id);
    await click('접수·긴급도 분류');
    await text(/P1 · 4시간/);
    for (const label of ['시설·공급 여건 확인', '재급수 결정 기록', '일정 변경안 제출',
      '일정 변경 승인·게시']) await click(label);
    const schedule = await app.locator('.card').filter({ hasText: '게시된 관개 시간표' }).innerText();
    assert.match(schedule, /08:00[\s\S]*12:00[\s\S]*100 m³/);
    for (const label of ['실제 급수 기록 연결', '독립 급수 이행 검증', '농민에게 변경·급수 결과 고지',
      'Step 16 · 농민 결과로']) await click(label);
    await assertCase(id);
    await page.reload();
    await app.getByRole('heading', { name: /Step 16/ }).waitFor();
    await assertCase(id);

    const secondContext = await browser.newContext();
    try {
      const second = await secondContext.newPage();
      await second.goto(page.url());
      await second.getByRole('heading', { name: /Step 9/ }).waitFor();
      assert.equal(await second.locator('.case-head').count(), 0);
    } finally {
      await secondContext.close();
    }

    await click('급수 결과 확인');
    await click('제3자 · 해결 확인');
    await click('협동조합 · 사건 종료');
    await text('종료');
    const viewport = await page.evaluate(() => ({
      width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth
    }));
    assert.ok(viewport.scroll <= viewport.width, '390px layout does not overflow');
    await page.getByRole('button', { name: '처음부터' }).click();
    await page.getByRole('button', { name: '초기화' }).click();
    await app.getByRole('heading', { name: /Step 9/ }).waitFor();
    assert.equal(await page.getByRole('button', { name: '16 · 농민 확인' }).isDisabled(), true);
    assert.deepEqual(apiCalls, []);
    assert.deepEqual(errors, []);
    console.log('ACCOUNT_FREE_REHEARSAL_PASS Steps 9–16, O/X, same case, reload, reset, mobile, no API requests');
  } finally {
    await context.close();
  }
}

module.exports = { testAccountFreeRehearsal };
