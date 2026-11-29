# Self-pump conditional support policy (stage 1/4)

**Scope:** Pure settlement calculation module only. No browser UI, API route, Supabase migration,
operational pump controls, settlement approval, ledger mutation, or payment functionality is added.

## Integration boundary

```js
const {calculateSettlement} = require('./benefit-settlement');
const result = calculateSettlement({
  baselineCosts, actualCosts, comparison, farmers,
  selfPumpParticipants, eligibilityReviewComplete, seasonId,
  approvals, threeStageDeliveryVerification, qualityDisputed
});
```

The established cost categories and the current `calculateSettlement()` formula implementation
are retained. `result.C0`, `result.C1`, `result.B`, `result.comparison`, and the normal
farmer pool use the original calculation path.

`SHARES` is a new prospective policy **60/25/10/3/2**; it is not a retroactive
conversion of previous settlement snapshots. The exported `LEGACY_SHARE_KEY_MAP` helps
integrators identify renamed keys, but it **must not** be used to reprice historical awards.

`result.shares` is the *maximum policy allocation*, while `result.distributed` is
the actual provisional accounting:
- `farmers`, `operators`, `platform`
- `reserve` (base 3% plus *verified* unused conditional support)
- `selfPumpSupport` (capped provisional support)
- `selfPumpSupportHeld` (unverified conditional pool, never available for reserve)

These fields always reconcile to `B` using safe integer VND. At any incomplete eligibility
review, the whole conditional pool is conservatively HELD; unused support is **not**
automatically reallocated to eligible farmers. An empty participant array is **not** proof of
no eligible farmers: set `eligibilityReviewComplete=true` only after a verified complete
season/service-area inventory.

## Participant record (per farm and season)

```js
{
  farmId: 'F001',
  serviceAreaId: 'RMU-01',
  seasonId: '2026-DS',
  sharedConnectionStatus: 'CONNECTED', // or INDEPENDENT_SOURCE, NOT_CONNECTED, UNKNOWN
  sharedServiceBaseFeeVnd: 2800000,
  contractVerified: true,
  privatePumpStatus: 'SELF_FUNDED', // or NOT_USED, UNKNOWN
  verifiedPrivatePumpingCostVnd: 100000, // verified individual cost, not project cost
  otherPrivateCostSupportVnd: 0, // other already-funded cost must be subtracted
  agreementStatus: 'REGISTERED_BEFORE_SEASON',
  evidenceIds: ['contract-01', 'meter-01'],
  privatePumpCostEvidenceIds: ['meter-01'],
  reviewedBy: 'reviewer-id',
  reviewedAt: 'ISO timestamp',
  verificationStatus: 'VERIFIED'
}
```

All monetary fields are nonnegative safe integer **VND**, and missing is distinct from 0.
Unverified location, shared water connection, agreement, fee, cost, or evidence -> `PENDING_VERIFICATION`;
only independent-source/other explicitly disqualifying facts -> `INELIGIBLE`.

A participating self-pump farm may receive both its ordinary share of the farmers' 60% pool
and a separately capped share of the 2% pool. Self-pump shares depend **only on verified
shared-service contract fees**, not personal pumping costs or reported risk.

```
conditionalPool = maxPolicyShare('selfPumpSupport', B)
provisionalShare_i = conditionalPool * sharedBaseFee_i / sum(eligibleSharedBaseFees)
support_i = min(provisionalShare_i, max(0, verifiedPrivateCost_i - priorPrivateSubsidy_i))
releasedReserve = reviewComplete ? conditionalPool - sum(support_i) : 0
held = reviewComplete ? 0 : conditionalPool
finalReserve = baseReserve + releasedReserve
```

VND integer remainder allocation is deterministic and sum-preserving. The cap is applied
**after** apportionment, without redistributing any unused amount to another farm.

`result.farmerSettlements[]` includes `farmId`, `seasonId`,
`normalFarmerRebateVnd`, `selfPumpSupportVnd`, `contractIrrigationFeeVnd`,
`amountAlreadyPaidVnd`, `finalPayableVnd`, `unappliedCreditVnd`,
`supportStatus`, `paymentStatus`, `cashRefundAuthorized`.
Missing prepayment -> `finalPayableVnd=null`, never an invented zero.
Negative invoice balances become 0 payable plus `unappliedCreditVnd`;
no cash refund is authorized by this module.

## Approval interface for stage 3

`approvals.normalDeliveryReviewed`, `cooperativeApproved`, and
`independentVerified` remain available for compatibility. The input field
`threeStageDeliveryVerification` is reserved for verified server-originated delivery
review results. **Any caller-provided flags are informational only.**

At this stage `finalized=false`, `payableShares=null`,
`payableFarmers=null`, `paymentAuthorization='SERVER_VERIFICATION_REQUIRED'`,
and farmers' `paymentStatus='NOT_PAYABLE'` regardless of browser-provided flags.
Stage 3 must authenticate the reviewer, resolve disputes, verify source/evidence,
check cooperative approval from persisted immutable records, and sign/commit the
approved snapshot on the server. This module must not be upgraded to accept an
`approved=true` browser flag as authority.

## Persistence and change boundaries

No database migration/API contract is introduced at this stage; therefore there is
**no server write, authoritative approval, or actual payout** in this PR.
Future persistence needs a season-specific verified participant/evidence table,
immutable settlement snapshot version, audit events, support HELD/release postings,
and role-constrained server approval. Reconcile with existing Supabase migrations
before adding these entities in a later stage.

This PR does not modify `weekly-supply.js`, `water-flow.js`, AWD logic, role screens,
`index.html`, RMU/farm data, API handlers, or Supabase migrations.

## Verification

Run `npm test` inside `chau-phu-full-program-deployment/`. Targeted tests exercise
A-F policy cases, original cost-validation cases, pending/held, no duplicate evidence,
rounding, negative invoice avoidance and a 50-demo-farm example.
Demo inputs are not measured operating evidence or contractual obligations.
