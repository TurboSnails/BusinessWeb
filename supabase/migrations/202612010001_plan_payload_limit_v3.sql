-- 计划云同步：payload 上限从 512 KiB 提到 v3 文档上限（1,716,544）+ 2 KiB 余量 = 1,718,592。
-- 由站长在 Supabase 上手动执行；应用侧 plan-sync 在撞到旧库限制时会提示本文件名。
begin;

do $$
declare c text;
begin
  select conname into c
  from pg_constraint
  where conrelid = 'public.businessweb_plan_snapshot'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) ilike '%octet_length%payload%'
  limit 1;
  if c is not null then
    execute format('alter table public.businessweb_plan_snapshot drop constraint %I', c);
  end if;
end $$;

alter table public.businessweb_plan_snapshot
  add constraint businessweb_plan_snapshot_payload_bytes_check
  check (payload is null or (
    jsonb_typeof(payload) = 'object'
    and payload @> '{"schemaVersion":1}'::jsonb
    and octet_length(payload::text) <= 1718592
  ));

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
    or not (next_payload @> '{"schemaVersion":1}'::jsonb)
    or octet_length(next_payload::text) > 1718592 then
    raise exception 'invalid plan payload';
  end if;
  update public.businessweb_plan_snapshot
    set payload = next_payload, revision = revision + 1, updated_at = now()
    where id = 1 and revision = expected_revision
    returning revision into result_revision;
  return result_revision;
end;
$$;

revoke all on function public.businessweb_put_plan_snapshot(bigint,jsonb)
  from public, anon, authenticated;
grant execute on function public.businessweb_put_plan_snapshot(bigint,jsonb)
  to service_role;
notify pgrst, 'reload schema';
commit;
