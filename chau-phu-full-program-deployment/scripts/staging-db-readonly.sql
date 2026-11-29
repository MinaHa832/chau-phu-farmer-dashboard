\set ON_ERROR_STOP on
-- Run exclusively against a separate, owner-approved Supabase staging project.
-- PGOPTIONS default_transaction_read_only=on enforces no writes, including RPCs.
BEGIN READ ONLY;
DO $$
DECLARE farm_count integer; rmu_count integer; missing text;
BEGIN
 SELECT count(*),count(distinct rmu) INTO farm_count,rmu_count FROM public.mekong_farms;
 IF farm_count<>54 OR rmu_count<>18 THEN
  RAISE EXCEPTION 'STAGING_FARM_RMU_MISMATCH: farms %, RMUs %',farm_count,rmu_count;
 END IF;
 SELECT string_agg(item,', ') INTO missing FROM (
  SELECT item FROM (VALUES
   ('table public.mekong_delivery_checks',to_regclass('public.mekong_delivery_checks') is not null),
   ('table public.mekong_delivery_approvals',to_regclass('public.mekong_delivery_approvals') is not null),
   ('table public.mekong_risk_cases',to_regclass('public.mekong_risk_cases') is not null),
   ('table public.mekong_case_safety',to_regclass('public.mekong_case_safety') is not null),
   ('RPC public.mekong_delivery_snapshot(text)',to_regprocedure('public.mekong_delivery_snapshot(text)') is not null),
   ('RPC public.mekong_delivery_gate_snapshot(text)',to_regprocedure('public.mekong_delivery_gate_snapshot(text)') is not null),
   ('RPC public.mekong_delivery_command(text,jsonb,integer)',to_regprocedure('public.mekong_delivery_command(text,jsonb,integer)') is not null),
   ('RPC public.mekong_case_snapshot(text)',to_regprocedure('public.mekong_case_snapshot(text)') is not null),
   ('RPC public.mekong_case_command(text,jsonb,integer)',to_regprocedure('public.mekong_case_command(text,jsonb,integer)') is not null),
   ('RPC public.mekong_case_safety_snapshot(text)',to_regprocedure('public.mekong_case_safety_snapshot(text)') is not null),
   ('RPC public.mekong_case_safety_command(text,jsonb,integer)',to_regprocedure('public.mekong_case_safety_command(text,jsonb,integer)') is not null)
  ) AS x(item,valid) WHERE NOT valid
 ) t;
 IF missing IS NOT NULL THEN RAISE EXCEPTION 'STAGING_MIGRATION_INCOMPLETE: %',missing; END IF;
 IF has_function_privilege('anon','public.mekong_delivery_gate_snapshot(text)','EXECUTE')
  OR NOT has_function_privilege('authenticated','public.mekong_delivery_gate_snapshot(text)','EXECUTE')
 THEN RAISE EXCEPTION 'STAGING_GATE_RPC_ACCESS_UNEXPECTED'; END IF;
 IF EXISTS (
  SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relname IN
   ('mekong_delivery_checks','mekong_delivery_approvals','mekong_risk_cases','mekong_case_safety')
  AND (c.relkind NOT IN ('r','p') OR NOT c.relrowsecurity)
 ) THEN RAISE EXCEPTION 'STAGING_RLS_NOT_ENABLED'; END IF;
 IF EXISTS (
  SELECT 1 FROM (VALUES
   ('public.mekong_delivery_checks'::regclass),
   ('public.mekong_delivery_approvals'::regclass),
   ('public.mekong_risk_cases'::regclass),
   ('public.mekong_case_safety'::regclass)
  ) t(oid)
  WHERE has_table_privilege('anon',t.oid,'SELECT')
   OR has_table_privilege('anon',t.oid,'INSERT')
   OR has_table_privilege('authenticated',t.oid,'INSERT')
 ) THEN RAISE EXCEPTION 'STAGING_DIRECT_TABLE_ACCESS_UNEXPECTED'; END IF;
 RAISE NOTICE 'STAGING_SCHEMA_RLS_PREFLIGHT_PASS: farms %, RMUs %',farm_count,rmu_count;
END $$;
COMMIT;
