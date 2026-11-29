# Delivery compliance and operator bonus — stage 2/4

This change is **additive** to `feature/self-pump-incentive-policy`. No changes to
`weekly-supply.js`, `water-flow.js`, AWD computation, 45/30/15/10 water allocation,
`benefit-workflow.js`, `role-portals.js` or PR #21.

## 1. Current source integration

Existing `benefit-workflow.js`:
- `operationId(weekStart, farmId)` uses the key `weekStart|farmId`.
- `deliveryFor()` first uses `operations.actualM3`; request `deliveredM3`
  serves only as a fallback. **Never add the same physical delivery twice.**
- `handleOperationSave()` writes existing weekly operation quantities and status.
  `handleRequestQueueSave()` writes request progress, not independently verified delivery.
- Existing `role-portals.js` `scheduleRows()` and `renderSchedule()`
  render the same calendar from the published allocation plan.

The new separate source of verified decisions is `delivery-compliance.js`.
A saved operation alone **never implies O**, and missing measured data is `null`.

## 2. Pure calculation interface

```js
const {
 evaluateDeliveryCompliance, evaluateSeasonCompliance,
 evaluateOperatorBonusEligibility, createDeliveryLookup, resolveDeliveryEvidence
} = require('./delivery-compliance');

const one = evaluateDeliveryCompliance(serverCombinedPlanOperationAndReview);
// COMPLIANT / NON_COMPLIANT / UNVERIFIED / NOT_REQUIRED

const season = evaluateSeasonCompliance(serverReviewRecords, {
 expectedObligations: allPublishedFarmWeekDuties, // required, complete registry
 serviceAreaId: 'RMU-01', seasonId: '2026-DS'
});

const bonus = evaluateOperatorBonusEligibility(
 calculateSettlement(settlementInputs), season,
 serverApprovedAuthorization // NEVER client asserted flags
);
// PERFORMANCE_PAYABLE / PERFORMANCE_HOLD / PERFORMANCE_REVIEW_REQUIRED / NO_POSITIVE_SAVINGS
```

`calculateSettlement()` is not changed. Operators' 25% share comes from
`settlement.shares.operators`; the function does not recompute `B` or change basic
wages or maintenance. **The pure function is not a payment endpoint**: its authorization
argument must be built from server-verified review/settlement state, never browser fields.
The stage-1 module's `finalized:false`, `payableShares:null` and
`paymentAuthorization:'SERVER_VERIFICATION_REQUIRED'` remain unchanged.

Missing approved plan deadline, required M3, independently verified quantities, field
arrival, or reviewers -> `UNVERIFIED`. A confirmed and independently validated
shortfall, late delivery, terminal non-arrival or non-delivery -> `NON_COMPLIANT`.
For approved zero-delivery AWD weeks with `approvedNoDeliveryDuty=true` return
`NOT_REQUIRED`, not water savings. No preset tolerance is assumed.

A zero-obligation entire season is **not** automatically bonus eligible.
With 49 O / 1 X, the whole 25% performance pool remains on HOLD pending
contractual analysis. Legitimate safety shutdown never silently becomes O.

## 3. Additional approved plan fields required

The current plan publishes `weeks[].rows[].plannedM3`. To yield
a positive O result the **authorized plan publisher** must also add
`seasonId` to the `planning` settings payload and these fields on each row:

```js
{
 requiredDeliveryM3: 100,
 approvedDeliveryStartAt: '2026-03-02T00:00:00Z',
 approvedDeliveryDeadlineAt: '2026-03-07T18:00:00Z',
 deadlineBasis: 'COMPLETION', // alternatively START, contract defined
 approvedNoDeliveryDuty: false,
 approvedVolumeToleranceM3: null, // optional, only if approved before season
 approvedToleranceSourceVerified: false
}
```

The new RPC **reads** this metadata from the server's `mekong_settings.planning`
and does not let an operator supply `approvedPlanVersion`, `requiredDeliveryM3`
or deadlines in the review command. New published versions remain separate;
old evidence snapshots remain available and new plans require fresh verification.

Current deployed plans without such approved information will remain
`UNVERIFIED` until their publisher supplies a valid approved version.
The migration itself cannot invent a contract deadline or a 100m3 duty.

## 4. Role-specific server review actions

New authenticated endpoint: `GET /api/delivery?seasonId=2026-DS`
and `POST /api/delivery` with
`{action, expectedVersion, data}`.

| Role | Action | Server rule |
|---|---|---|
| Operator | `delivery.operation.record` | RMU scoped; times and meter references; M3 comes from server `operations`. |
| Platform | `delivery.platform.review` | MATCH / MISMATCH / INSUFFICIENT; cannot self-approve operator's report. |
| Manager (independent field) | `delivery.manager.review` | Arrival and verified evidence; server computes O/X/UNVERIFIED/NOT_REQUIRED. |
| Manager | `delivery.manager.resolve_dispute` | Evidence required; resets independent verification to UNVERIFIED. |
| Cooperative | `delivery.cooperative.review` | All published farm-weeks verified; separate `DELIVERY_REVIEWED` only. |
| Farmer | `delivery.farmer.dispute` | Own farm only; suspends verified status, records appeal. |

All command identity/roles/RMU permissions are resolved by server `auth.uid()`,
not by `data.role` or `data.complianceStatus`. Every change appends
`before_data/after_data` to the pre-existing `mekong_audit` table.
Updates use expected-version guards and preserve approved-plan snapshots.
A new operation, disputed delivery or revised plan invalidates the old result.

**Demo:** `?workspace=demo` denies POST with `DEMO_READ_ONLY`.
No demo authorization can create a live delivery or payout approval.
Direct table access by `anon/authenticated` is revoked; only new RPCs expose
scoped data. The existing `mekong_command` and `mekong_snapshot` remain unchanged.

The cooperative server RPC issues only a **delivery review certificate**,
`settlementPayable=false`: no real settlement/payout can be approved until
verified stage-1 cost and contract inputs are persisted, quality disputes
resolved, and a separate server-executed settlement authorization is implemented.
Do not treat a client-created `PERFORMANCE_PAYABLE` result as finance authority.

## 5. Existing manager panel and calendar integration

The optional `delivery-manager-panel.js` exposes
`window.MekongDeliveryManagerPanel.mount(container,{role:'manager',seasonId})`.
Mount it inside the existing manager/reports verification section **after login**.
It reads server review state and submits proposed independent evidence; it does
not itself compute O/X or introduce a new top-level tab. PR #21 integration
can insert this subpanel without touching the underlying calendar engine.

For the AWD calendar, use a **single shared server snapshot** and the
`createDeliveryLookup` API; do not implement a new O/X rule in `renderSchedule()`:

```js
const lookup = createDeliveryLookup(serverRecords, allPublishedObligations, {
 planVersionsCurrent: true
});
const week = lookup.getDeliveryCompliance(farmId, weekStart);
const season = lookup.getSeasonCompliance(serviceAreaId, seasonId);
```

Return fields:
`complianceStatus,plannedM3,actualM3,approvedDeadlineAt,verifiedAt,failureReason,reviewStatus`.
Show `history` in a details modal for authorized managers/operators.
Farmer server snapshots suppress internal operator and review records.

## 6. Validation and deployment boundary

`node --test tests/delivery-compliance.test.cjs tests/delivery-api.test.cjs`
checks the 12 requested scenarios plus additional guards.
`npm test` also includes existing tests and the new PGlite migration/security
integration tests (`tests/delivery-database.test.cjs`).
**Do not deploy the migration until the PGlite checks and a staging Supabase
migration have completed**; a successful Vercel build alone does not test SQL
access control. DB changes are isolated in
`supabase/migrations/202611290001_delivery_compliance.sql`, not applied
to production by this PR.

The existing `planning.publish` path must preserve the new metadata fields;
current publishing UI does not enter them. No production O or operator bonus
is implied until the approval data and real evidence are available.
