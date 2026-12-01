# Demand and stage-supply correction — 2026-12-01

Based on current main `9a875bd`, preserving the later guest/rehearsal and facility handoff work.

## Scope and cause

- Synthetic C farms in RMU-03, 06, 09, 12, 15 and 18 used jackfruit. The retained jackfruit source has January–April coefficients only; the May–August demo correctly refused to invent the missing coefficients and held the whole RMU.
- With explicit user authorization, only those six synthetic crops/varieties become mango. IDs, names, area, dates, irrigation, AWD and risk inputs are retained. The existing mango coefficients are literature transfers (Brazilian semi-arid orchard), **not locally calibrated Vietnamese values**.
- Jackfruit rules, ET₀/Kc/effective-rain/AWD formulas, 45:30:15:10 allocation weights, benefit distribution, independent review, authority and audit rules are unchanged.
- Existing shared-demo farms are repaired through the audited `farm.upsert` command when the platform operator prepares the full scenario. No real-account farm is automatically changed.

## Supply connection

The full-scenario action now calls the existing stage/discharge model workspace and applies its conservative weekly records to the same RMU allocation engine. It no longer silently replaces supply with the unrelated 28–54 m³/h pump-runtime demo.

The chain is stage → existing synthetic rating curve → source share and facility limits → operating hours, losses and planning margin → RMU supply ceiling → allocation. Existing curves are retained on subsequent runs, so stage changes affect the result. Freshness, station/datum, range and independent-review checks for **real** models remain unchanged.

If MRC is unavailable, a visibly synthetic stage is used. A stale reading may anchor a **historical synthetic scenario only**: its original observation timestamp is preserved. No timestamp is relabelled as a fresh measurement. One stage and set of operating conditions is held over all 16 weeks; it is **not a forecast of weekly river conditions or measured RMU capacity**.

The operator must review and publish the plan using existing Shared plan management before farmers and pump operators receive it.

## Preserved missing-data safeguards

Held cards show **known partial demand**, the affected farm and the missing/partial reason. Supply ceiling and planned allocation have separate labels. Legitimate partial harvest weeks still require review; they are not converted to zero or fabricated complete weeks.

The unedited seed's RMU-01-A first week is an AWD dry week with 0 m³ planned intake. The **current shared-demo Farm A has user edits (1 ha, 2026-05-01 planting)** and its first-week demand is **81.9 m³**. Preserve those edits and keep Farm A week 1 free of transactions; use another farm/week for write validation.

## Validation

- Final automated suite, including teammate update `c006098`: **184/184 passed**.
- All 54 farms, 18 RMUs and original retained-input digest checked.
- All six replacement C farms calculate all 16 weeks; May jackfruit still refuses unsupported Kc.
- Actual embedded climate archive used. Effective rain is deducted once; allocations stay within both each farm's request and each RMU's stage-derived supply.
- Lower stage on the same curve reduces supply and total allocation.
- Local browser: full scenario created 288 stage-based supply records. Week 1 RMU-09 requested/allocated 178.6 m³, supply ceiling 354.2 m³; all 18 RMUs calculated without missing-Kc holds.
- Managed preview: six existing shared-demo crops updated through canonical commands. A fresh Châu Đốc observation (0.623 m at 2026-12-01 19:30 Vietnam time) was available; Tân Châu was available and Vàm Nao was missing. Missing readings were not invented.
- The previous synthetic curve covered 0.83–2.83 m and correctly refused the lower stage. Explicitly preparing new **synthetic** curves through the existing model button resolved this demo setup issue; the loader now takes flow errors to the model screen with recovery instructions. No real-model range check was relaxed.
- On the same new curve, refreshing the stage to the 19:45 reading changed the displayed RMU-01 supply from 355.2 to 346.7 m³. The full-scenario action then generated/applied 288 records successfully, and the shared plan was published.
- Managed preview → actual shared Supabase demo: farmer RMU-01-B week 2 automatically requested **223.2 m³** → assigned pump operator saved processing → completed **223.2 m³** → farmer saw the same completed amount. RMU-01-A week 1 was not written.
- Pre-change owner-only recovery snapshot `before-demand-stage-fix-20261201` contains the 54 farms, settings and 13 existing items. Final transaction cleanup and production smoke checks are recorded after merge.

## Reversible shared-demo cleanup

Owner-only maintenance scripts are **manual**, never part of the build or automatic migrations:

- `supabase/maintenance/archive-shared-demo-deliveries.sql`: archive then clear only `mekong_demo.mekong_items` requests and operations. It aborts for non-synthetic farms or a reused archive batch.
- `supabase/maintenance/restore-shared-demo-deliveries.sql`: restore original complete rows, aborting on conflicting new IDs; no new record is overwritten.

The archive denies anonymous/authenticated table access. Real `public` data, all farms and profiles, planning, notices, settlements, and audit history remain intact. Cleanup is performed after end-to-end write validation so presentation records remain empty.
