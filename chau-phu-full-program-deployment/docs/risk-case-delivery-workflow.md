# Risk-case / delivery / AWD schedule feedback (stage 3/4)

**Working branch:** `feature/risk-case-delivery-workflow` based on
`feature/delivery-compliance-bonus`. This is a proposal for review, not an authorized
on-farm dispatch system.

## Existing code preserved and reused

- `benefit-workflow.js` continues to own existing request/incident/operation entry,
  `deliveryFor()`, `handleRequestSubmit()`, `handleRequestQueueSave()`, and
  `handleIncidentSubmit()`. The new workflow stores a **single risk case** in
  `mekong_risk_cases`; a prior request is linked by `linkedRequestId` after
  server verification. No second water request and no double counting of
  `operations.actualM3` plus `requests.deliveredM3`.
- `role-portals.js` `renderOwnReports()` and `renderSchedule()` are unchanged.
- `workspace-features.js` gains only a loader and a render hook for the
  `risk-case-portal.js` subpanel, without new top-level menus. The farmer's
  existing three home paths remain intact.
- `delivery-compliance.js` and its O/X/UNVERIFIED/NOT_REQUIRED rules remain
  unchanged. `case-delivery-bridge.js` reads verdicts from stage 2.
- Published water-demand, AWD, RMU supplies, 45/30/15/10 allocations, and
  settlement B/60:25:10:3:2 calculation are not rewritten.

The optional old `v61-supervision.js` is not present on the base branch. The
new pure `risk-case-engine.js` implements the **explicit** P0/P1/P2 rules from
the development instruction rather than claiming source parity with an
unavailable historical file.

## Source of truth and contract

1. `POST /api/cases` `{action:'case.create',expectedVersion:0,data:{...}}`
   creates one `caseId`. Farmer identity and assigned farm/RMU are resolved from
   Supabase JWT and `mekong_profiles/mekong_farms`; not browser-supplied
   identifiers. Co-op users may proxy-create for a farmer of their assigned RMU
   with `sourceChannel:'phone'|'paper'`. Other users cannot act as farmers.
   `receivedAt` comes from the database clock. Salinity-only cases have
   `linkedRequestId:null` without creating a volume request.
2. Each transition uses `expectedVersion` and the **same** `caseId`; duplicate
   linked request IDs are prevented by a unique partial index.
3. Server snapshot `GET /api/cases` is scoped: farmer sees own farm, operator
   and co-op their RMU, platform/manager their authorized scope. The API merges
   independently scoped `mekong_case_safety_snapshot()` into the case record.
4. Server preserves before/after in `mekong_audit`; original plan rows and
   `operation.upsert` records remain unchanged.
5. `?workspace=demo` is **read only**, separated from production: browser
   demo cannot submit a live report, approve a plan, stop pumps or settle money.
   If no real Supabase deployment has applied the new migrations, the panel
   reports a server error rather than pretending to store shared data.

### Core case input

```json
{
 "caseId":"CASE-uuid",
 "caseType":"WATER_SHORTAGE | DELIVERY_DELAY | SALINITY_WARNING",
 "linkedRequestId":null,
 "description":"Farmer-reported concern",
 "requestedDeliveryAt":"2026-12-01T08:00:00Z",
 "requiredByAt":"2026-12-02T18:00:00Z",
 "fieldSalinity":null,
 "salinityUnit":null,
 "measurementAt":null,
 "measurementLocation":null,
 "measurementSource":null,
 "evidenceIds":[]
}
```

The server also determines `farmId`, `rmu`, `serviceAreaId`,
`seasonId`, `receivedAt`, `status`, `priority`, actor identifiers
and history. Unverified/missing values remain null or UNVERIFIED.

## Risk decisions

| Trigger | Result | Service target (pilot, NOT legal SLA) |
|---|---|---|
| Verified safety danger or urgent field check | P0 | Contact within 30 min |
| Due within 24 hours or confirmed approved delay | P1 | Acknowledge 1 h, field start 2 h, interim decision 4 h |
| Due later than 24 h, no urgent evidence | P2 | Acknowledge 4 h, decide 24 h |
| Missing deadline and no confirmed danger | UNVERIFIED | Collect evidence |

`evaluateResponseDeadline` calculates `OVERDUE` and asks for follow-up;
it does **not** adjudicate a crime, contractual default, or government violation.

For salinity and facility hazards:
- No onsite measurement: `MEASUREMENT_REQUIRED`; region alert only:
  `CAUTION`; incompatible units or missing policy:
  `UNVERIFIED`; conflict: `RECHECK_REQUIRED`.
- Platform may register a **source-annotated, versioned comparison rule** under
  `case-risk-policy:<RMU>:<crop>:<stage>`. It is explicitly marked
  `isLegalStandard:false` and is **not** proof of regulatory validity.
- Independent manager checks actual location/time/unit/source/evidence and crop
  identity; verified value exceeding the registered threshold:
  `INTAKE_HOLD_RECOMMENDED`, not an automatic pump stop.
- Only an assigned operator records a stopped pump with executed timestamp,
  reason, approved procedure, evidence and resume conditions.
- Resume requires independent manager retest below/at the matching threshold
  (same unit), facility inspection, evidence and then the operator's actual
  execution log. None of these RPCs actuates a pump.

`evaluateSupplyFeasibility` is a pure engine taking **verified**
connection/contract/pump-capacity/available-hours/water-quality/deadline
inputs. If missing, it yields UNVERIFIED; MRC main-stem stage alone is
insufficient. The new database intake does not fabricate these fields.
Reported broken equipment can be investigated and an operator can propose
`CANNOT_SUPPLY`, but availability is not automatically declared verified.

## Server workflow

| State change | Allowed actor | Record |
|---|---|---|
| RECEIVED | Farmer, assigned cooperative proxy | Time, origin, requested/required time |
| TRIAGED | Cooperative for its RMU | P0/P1/P2 assessment and evidence |
| FEASIBILITY_REVIEW | Cooperative | Connection/facility/water quality review; unknown remains unknown |
| OPERATOR_DECISION | Operator for its RMU | REDELIVERY / RESCHEDULE / CANNOT_SUPPLY and mandatory reason/evidence |
| PLAN_CHANGE_PENDING | Operator | Copies the initial published farm/week row and plan version |
| PLAN_PUBLISHED | Platform | Publishes a *versioned operational schedule overlay* in `mekong_settings`, preserves original |
| DELIVERY_IN_PROGRESS | Operator | Links existing operation record/version; no second physical delivery |
| DELIVERY_REVIEW | Independent manager | References stage 2 server verdict, never client-declared O |
| CORRECTIVE_ACTION_REQUIRED | Manager | Reason, recheck; third-stage payout remains blocked |
| RESOLVED | Manager | Independent compliant/not-required verdict + notice + no unresolved dispute |
| CLOSED | Assigned cooperative | Confirms resolved evidence and farmer notification |

Independent manager cannot revise the operator's actual pump volume.
Farmer `case.farmer.dispute` reverts linked delivery verification to
UNVERIFIED and holds an existing stage-2 delivery approval; it does not
automatically establish intent, corruption, personal responsibility or
financial penalties.

### Publishing boundary

The case publication RPC **does not edit** the main `planning.plan.weeks[].rows`
values. It writes a version-linked **operational schedule overlay** to
`mekong_settings` as `case-plan:<caseId>`, containing original and new
timestamps, platform actor, reason and published source version.

`getCaseCalendarOverlay()` / `calendarWithCases()` reads the base plan plus
authorized case overlay and displays original date, revised date, case ID
and stage-2 O/X status. The original planned M3, ETc, crop stage and AWD
values remain untouched. This is not a replacement for the core plan
publisher and does not promise more supply. If full plan-republication by
the existing `planning.publish` API is required for physical operations,
it needs an additional explicit integration step and review.

### Farmer notification

`case.notice.issue` creates an **append-only new notice** in the existing
`mekong_items(kind='notices')` using `notice-pref:<farmId>` for
app/paper channel. The existing `notice.deliver` and `notice.ack`
remain the handover/acknowledgment route; earlier notices are not rewritten.
App notices are records shown in the portal; **not SMS, push, email, or
proof of phone delivery**.

## Integration and 25% performance bonus

```js
const bridge = require('./case-delivery-bridge');
const overlay = bridge.calendarWithCases(serverPublishedPlan,
   serverCases,serverDeliveryReviews);
const quality = bridge.evaluateBonusWithRiskCases(
   settlement,seasonCompliance,serverCases,serverAuthorization,
   {seasonId,serviceAreaId,completeServerInventory:true}
);
```

Only a **complete, server-authorized case inventory** may set
`completeServerInventory:true`. Missing inventory, unresolved/appealed case,
or independently verified X blocks the operator's performance share; it
does not reduce ordinary wages/maintenance costs. Existing stage-2
`paymentAuthorization:'SERVER_VERIFICATION_REQUIRED'` still applies:
the bridge is not a payment API, and a browser-provided approval flag
must never authorize actual funding.

## Storage and deployment

New SQL migrations (run after stage 2's `202611290001_delivery_compliance.sql`):
- `202611290002_risk_cases.sql`: cases, case status RPCs, published schedule
  overlays, audit and notices.
- `202611290003_case_safety.sql`: separately versioned
  salinity/stop/resume evidence RPCs and independently stored records.

This PR does **not** deploy or mutate production Supabase. Apply in a staging
database first and run PGlite + real RLS/security tests before production.
Existing `mekong_command`, `mekong_snapshot`, local demo stores, farmer
master, 18 RMUs and 54 pilot farmers remain unchanged.

## QA instructions / limitations

- `node --test tests/risk-case-engine.test.cjs tests/case-delivery-bridge.test.cjs`
  verifies explicit policy thresholds, P0/P1/P2, actual stop separation,
  shortfall/failure causes, case transitions, calendar overlays and bonus HOLD.
- `node --test tests/risk-case-api.test.cjs` checks authenticated RPC and demo
  isolation.
- `npm ci && npm test` executes all tests including
  `tests/risk-case-database.test.cjs`. An on-PR GitHub Actions workflow is
  included to run this suite if Actions are enabled.
- Browser role-gateway, real Supabase multi-device sync, all legacy
  screens, and actual production RLS are **UNVERIFIED** until a real
  staging integration/browser run. The standalone JS policy tests
  are not a substitute.

Demo inputs and reference safety thresholds are **DEMO_ASSUMPTION**, not
measurements or contracts. Actual physical pump dispatch requires local
operating authority and evidence not supplied in this repository.
