-- 我的计划快照放开 schemaVersion 1 / 2 / 3（2026-12-01）。幂等，重复执行不改数据。
-- 原迁移 202611140002_investment_plan.sql 的表约束与 businessweb_put_plan_snapshot 只收 schemaVersion 1；
-- 计划文档升到 v2 后，未执行本迁移时 server/plan-sync.ts 会把可无损降级的文档存成 v1，否则返回 503 提示执行本文件。
-- 大小上限仍为 524288 字节（octet_length(payload::text)）；更大的上限由后续迁移单独调整。
begin;

do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.businessweb_plan_snapshot'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%schemaVersion%'
  loop
    execute format('alter table public.businessweb_plan_snapshot drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.businessweb_plan_snapshot add constraint businessweb_plan_snapshot_payload_check_v3 check (
  payload is null or (
    jsonb_typeof(payload) = 'object'
    and (payload -> 'schemaVersion') in ('1'::jsonb, '2'::jsonb, '3'::jsonb)
    and octet_length(payload::text) <= 524288
  )
);

create or replace function public.businessweb_put_plan_snapshot(
  expected_revision bigint, next_payload jsonb
) returns bigint
language plpgsql
security invoker
set search_path = ''
as $$
declare result_revision bigint;
begin
  if expected_revision < 0 or expected_revision >= 9007199254740990
    or next_payload is null
    or jsonb_typeof(next_payload) <> 'object'
    or not ((next_payload -> 'schemaVersion') in ('1'::jsonb, '2'::jsonb, '3'::jsonb))
    or octet_length(next_payload::text) > 524288 then
    raise exception 'invalid plan payload';
  end if;
  update public.businessweb_plan_snapshot
    set payload = next_payload, revision = revision + 1, updated_at = now()
    where id = 1 and revision = expected_revision
    returning revision into result_revision;
  return result_revision; -- NULL means CAS conflict; UPDATE holds row lock
end;
$$;
revoke all on function public.businessweb_put_plan_snapshot(bigint,jsonb)
  from public, anon, authenticated;
grant execute on function public.businessweb_put_plan_snapshot(bigint,jsonb)
  to service_role;
notify pgrst, 'reload schema';
commit;
