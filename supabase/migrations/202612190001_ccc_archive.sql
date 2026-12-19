-- 仅存 BAMLH0A3HYC 日观测，单位为基点。服务端校验独立同步码后方可读取。
begin;
create table public.businessweb_ccc_archive (
  series_id text primary key check (series_id = 'BAMLH0A3HYC'),
  observations jsonb not null check (jsonb_typeof(observations) = 'array' and jsonb_array_length(observations) between 2400 and 3000),
  as_of date not null,
  updated_at timestamptz not null default now()
);
alter table public.businessweb_ccc_archive enable row level security;
revoke all on public.businessweb_ccc_archive from public, anon, authenticated;
grant select, insert, update on public.businessweb_ccc_archive to service_role;
commit;
