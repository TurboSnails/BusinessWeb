-- 在线博客文章：站长凭编辑口令写入；visibility=private 的文章只有带口令的请求能读到。
-- 只授权 service_role（经 /api/market-data/blog 访问），anon/authenticated 无任何权限。
begin;
create table if not exists public.businessweb_blog_posts (
  id uuid primary key,
  slug text not null unique check (char_length(slug) between 1 and 80 and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null check (char_length(btrim(title)) between 1 and 200),
  summary text not null default '' check (char_length(summary) <= 500),
  category text not null check (char_length(btrim(category)) between 1 and 30),
  tags text[] not null default '{}' check (cardinality(tags) <= 10),
  content text not null check (char_length(btrim(content)) > 0 and octet_length(content) <= 1048576),
  visibility text not null default 'private' check (visibility in ('public','private')),
  revision bigint not null default 1 check (revision >= 1),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists businessweb_blog_posts_listing on public.businessweb_blog_posts(visibility, published_at desc nulls first, updated_at desc);
alter table public.businessweb_blog_posts enable row level security;
revoke all on public.businessweb_blog_posts from public, anon, authenticated;
grant select, insert, update, delete on public.businessweb_blog_posts to service_role;

-- published_at：第一次设为公开时记下，之后改回私密再公开也保留首次公开日期。
create or replace function public.businessweb_create_blog_post(post_id uuid, post_slug text, post_title text, post_summary text, post_category text, post_tags text[], post_content text, post_visibility text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare saved public.businessweb_blog_posts;
begin
  begin
    insert into public.businessweb_blog_posts(id, slug, title, summary, category, tags, content, visibility, published_at)
    values (post_id, post_slug, post_title, post_summary, post_category, post_tags, post_content, post_visibility,
            case when post_visibility = 'public' then clock_timestamp() end)
    returning * into saved;
  exception when unique_violation then
    if exists (select 1 from public.businessweb_blog_posts where id = post_id) then return jsonb_build_object('status','conflict'); end if;
    return jsonb_build_object('status','slug_taken');
  end;
  return jsonb_build_object('status','ok','post',to_jsonb(saved));
end;
$$;

create or replace function public.businessweb_update_blog_post(post_id uuid, expected_revision bigint, post_slug text, post_title text, post_summary text, post_category text, post_tags text[], post_content text, post_visibility text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare saved public.businessweb_blog_posts;
begin
  select * into saved from public.businessweb_blog_posts where id = post_id for update;
  if not found then return jsonb_build_object('status','missing'); end if;
  if saved.revision <> expected_revision then return jsonb_build_object('status','conflict'); end if;
  begin
    update public.businessweb_blog_posts
    set slug = post_slug, title = post_title, summary = post_summary, category = post_category, tags = post_tags,
        content = post_content, visibility = post_visibility,
        published_at = coalesce(published_at, case when post_visibility = 'public' then clock_timestamp() end),
        revision = revision + 1, updated_at = clock_timestamp()
    where id = post_id returning * into saved;
  exception when unique_violation then
    return jsonb_build_object('status','slug_taken');
  end;
  return jsonb_build_object('status','ok','post',to_jsonb(saved));
end;
$$;

create or replace function public.businessweb_delete_blog_post(post_id uuid, expected_revision bigint)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare current_revision bigint;
begin
  select revision into current_revision from public.businessweb_blog_posts where id = post_id for update;
  if not found then return jsonb_build_object('status','missing'); end if;
  if current_revision <> expected_revision then return jsonb_build_object('status','conflict'); end if;
  delete from public.businessweb_blog_posts where id = post_id;
  return jsonb_build_object('status','ok');
end;
$$;

revoke all on function public.businessweb_create_blog_post(uuid,text,text,text,text,text[],text,text) from public, anon, authenticated;
revoke all on function public.businessweb_update_blog_post(uuid,bigint,text,text,text,text,text[],text,text) from public, anon, authenticated;
revoke all on function public.businessweb_delete_blog_post(uuid,bigint) from public, anon, authenticated;
grant execute on function public.businessweb_create_blog_post(uuid,text,text,text,text,text[],text,text) to service_role;
grant execute on function public.businessweb_update_blog_post(uuid,bigint,text,text,text,text,text[],text,text) to service_role;
grant execute on function public.businessweb_delete_blog_post(uuid,bigint) to service_role;

commit;
