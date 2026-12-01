// Browser transport for the authenticated platform's existing SQL commands.
import { PGlite } from './_guest/index.js';
import './delivery-compliance.js';
import './risk-case-engine.js';
import './case-delivery-bridge.js';

const storageKey = 'mekong.guest.v1';
const identityKey = storageKey + '.identity';
const roles = ['farmer', 'operator', 'cooperative', 'platform', 'manager'];
const safetyActions = new Set([
  'case.policy.publish', 'case.manager.safety', 'case.operator.safety.stop',
  'case.operator.safety.resume', 'case.operator.safety.resumeReview'
]);
let connection;
let actor = null;

function error(code, status = 400) {
  return Object.assign(new Error(code), { code, status });
}

async function lockWorkspace() {
  let id = sessionStorage.getItem(storageKey);
  if (!/^[a-f0-9-]{36}$/.test(id || '')) id = crypto.randomUUID();
  if (navigator.locks) {
    const attempt = key => new Promise((resolve, reject) => {
      navigator.locks.request(storageKey + '.' + key, { ifAvailable: true }, async lock => {
        resolve(Boolean(lock));
        if (lock) await new Promise(() => {});
      }).catch(reject);
    });
    if (!await attempt(id)) {
      id = crypto.randomUUID();
      if (!await attempt(id)) throw error('SERVICE_UNAVAILABLE', 503);
      sessionStorage.removeItem(identityKey);
    }
  }
  sessionStorage.setItem(storageKey, id);
  return id;
}

async function open() {
  const id = await lockWorkspace();
  const db = await PGlite.create('idb://mekong-guest-' + id);
  const previous = await db.query("select to_regclass('public.mekong_guest_initialized') as ready");
  if (!previous.rows[0].ready) {
    const response = await fetch(new URL('./_guest/setup.sql', import.meta.url));
    if (!response.ok) throw error('SERVICE_UNAVAILABLE', 503);
    await db.exec(await response.text());
  }
  return db;
}

function database() {
  connection ||= open();
  return connection;
}

export async function enter(selection) {
  if (!roles.includes(selection?.role)) throw error('INVALID_INPUT');
  const role = selection.role;
  const scope = role === 'farmer' ? selection.farmId :
    ['operator', 'cooperative'].includes(role) ? selection.rmu : null;
  if (role === 'farmer' && !/^DEMO-RMU-(?:0[1-9]|1[0-8])-[ABC]$/.test(scope || '')) throw error('INVALID_INPUT');
  if (['operator', 'cooperative'].includes(role) && !/^RMU-(?:0[1-9]|1[0-8])$/.test(scope || '')) throw error('INVALID_INPUT');
  const db = await database();
  const key = 'guest:' + role + (scope ? ':' + scope : '');
  const { rows } = await db.query('select user_id from public.mekong_profiles where user_id = md5($1)::uuid and approved and role = $2', [key, role]);
  if (!rows.length) throw error('FORBIDDEN', 403);
  sessionStorage.setItem(identityKey, JSON.stringify(selection));
  actor = rows[0].user_id;
  return snapshot();
}

export async function restore() {
  const data = sessionStorage.getItem(identityKey);
  return data ? enter(JSON.parse(data)) : null;
}

export function leave() {
  actor = null;
  sessionStorage.removeItem(identityKey);
}

async function scoped(run) {
  const id = actor;
  if (!id) throw error('AUTH_REQUIRED', 401);
  try {
    return await (await database()).transaction(async tx => {
      await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [id]);
      await tx.exec('set local role authenticated');
      return run(tx);
    });
  } catch (failure) {
    const code = /^[A-Z][A-Z_]{3,60}$/.test(failure.message) ? failure.message : 'INVALID_INPUT';
    const status = failure.code === '42501' ? 403 : ['40001', '23505'].includes(failure.code) ? 409 : 400;
    throw error(code, status);
  }
}

const value = async (tx, sql, args) => (await tx.query(sql, args)).rows[0].result;
const shared = tx => value(tx, 'select public.mekong_snapshot() as result');
const delivery = (tx, season = null) => value(tx, 'select public.mekong_delivery_snapshot($1) as result', [season]);
const cases = (tx, season = null) => value(tx, 'select public.mekong_case_snapshot($1) as result', [season]);
const reviews = (tx, season = null) => value(tx, 'select public.mekong_delivery_gate_snapshot($1) as result', [season]);

async function caseSnapshot(tx, season = null) {
  const data = await cases(tx, season);
  const safety = await value(tx, 'select public.mekong_case_safety_snapshot($1) as result', [season]);
  const indexed = new Map(safety.safetyRecords.map(record => [record.caseId, record]));
  return {
    ...data, riskPolicies: safety.policies,
    cases: data.cases.map(record => ({
      ...record, ...indexed.get(record.caseId),
      responseDeadline: globalThis.MekongRiskCaseEngine.evaluateResponseDeadline({
        receivedAt: record.receivedAt, requiredByAt: record.requiredByAt,
        caseType: record.caseType, serviceTargets: record.assessment?.serviceTargets,
        acknowledgedAt: record.assessment?.at,
        fieldCheckStartedAt: record.feasibility?.reviewedAt,
        operatorDecidedAt: record.operatorDecision?.decidedAt
      })
    }))
  };
}

function guestSnapshot(data) {
  const { members, ...visible } = data;
  return { ...visible, profile: { ...data.profile, guest: true }, workspace: 'guest' };
}

function snapshot() {
  return scoped(async tx => guestSnapshot(await shared(tx)));
}

export function request(pathname, body = null) {
  const url = new URL(pathname, location.origin);
  const season = url.searchParams.get('seasonId');
  if (body && (!body.data || Array.isArray(body.data) || typeof body.data !== 'object' ||
      typeof body.action !== 'string' || !Number.isSafeInteger(body.expectedVersion) || body.expectedVersion < 0)) {
    throw error('INVALID_INPUT');
  }
  const args = body ? [body.action, JSON.stringify(body.data), body.expectedVersion] : null;
  return scoped(async tx => {
    switch (url.pathname) {
      case '/api/shared':
        if (body?.action.startsWith('member.')) throw error('FORBIDDEN', 403);
        return guestSnapshot(body ? await value(tx, 'select public.mekong_command($1,$2::jsonb,$3) as result', args) : await shared(tx));
      case '/api/cases': {
        if (!body) return caseSnapshot(tx, season);
        const result = safetyActions.has(body.action)
          ? await value(tx, 'select public.mekong_case_safety_command($1,$2::jsonb,$3) as result', args)
          : await value(tx, 'select public.mekong_case_command($1,$2::jsonb,$3) as result', args);
        return { ...await caseSnapshot(tx), policyResult: body.action === 'case.policy.publish' ? result : null };
      }
      case '/api/delivery':
        return body ? value(tx, 'select public.mekong_delivery_command($1,$2::jsonb,$3) as result', args) : delivery(tx, season);
      case '/api/workflow':
        if (body) throw error('METHOD_NOT_ALLOWED', 405);
        return globalThis.MekongCaseDeliveryBridge.workflowSnapshot(
          await shared(tx), await cases(tx), await delivery(tx), await reviews(tx), 'BROWSER_WORKSPACE');
      default:
        throw error('NOT_FOUND', 404);
    }
  });
}
