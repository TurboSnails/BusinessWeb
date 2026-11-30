-- 计划云同步：只提高 payload 大小上限（schemaVersion 1/2/3 判断沿用 202612010002）。
-- 口径：octet_length(jsonb::text)。服务端 compact JSON 最大 v3 夹具约 1,716,544 字节，
-- jsonb::text（键排序 + ': ' / ', '）约 1,815,382 字节；这里取 2 MiB（2,097,152）留余量。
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
  add constraint businessweb_plan_snapshot_payload_bytes_v3_check
  check (payload is null or (
    jsonb_typeof(payload) = 'object'
    and (payload -> 'schemaVersion') in ('1'::jsonb, '2'::jsonb, '3'::jsonb)
    and octet_length(payload::text) <= 2097152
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
    or not ((next_payload -> 'schemaVersion') in ('1'::jsonb, '2'::jsonb, '3'::jsonb))
    or octet_length(next_payload::text) > 2097152 then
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
