-- 候选池快照放开 schemaVersion 2（docs/TODO-投资工具优化.md 6.2 候选身份规范化）。幂等，重复执行不改数据。
-- 原表约束（202610020003_candidates.sql）只允许 schemaVersion 1；未执行本迁移时 api/candidates-sync.ts 会退回存 v1 外壳，
-- 条目超出 v1 上限（合并重复出的长备注等）时返回 503 提示执行本文件。
begin;

do $$
declare c record;
begin
  -- 去掉所有检查 schemaVersion 的约束（原约束是匿名的表约束；重复执行时也会先去掉下面新加的那条）
  for c in
    select conname from pg_constraint
    where conrelid = 'public.businessweb_candidates_snapshot'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%schemaVersion%'
  loop
    execute format('alter table public.businessweb_candidates_snapshot drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.businessweb_candidates_snapshot add constraint businessweb_candidates_snapshot_payload_check_v2 check (
  jsonb_typeof(payload) = 'object'
  and (payload @> '{"schemaVersion":1}'::jsonb or payload @> '{"schemaVersion":2}'::jsonb)
  and jsonb_typeof(payload -> 'items') = 'array'
  and jsonb_array_length(payload -> 'items') <= 2000
);

commit;
