-- Jalankan seluruh file ini sekali di Supabase Dashboard > SQL Editor.

create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 32),
  created_at timestamptz not null default now()
);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(title) between 4 and 90),
  body text not null check (char_length(body) between 12 and 1600),
  category text not null check (category in ('Cerita', 'Pemikiran', 'Seni')),
  tags text[] not null default '{}',
  illustration_url text,
  created_at timestamptz not null default now()
);

alter table public.posts add column if not exists illustration_url text;

create table if not exists public.comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now()
);

alter table public.comments
  add column if not exists parent_comment_id uuid references public.comments (id) on delete cascade;

create table if not exists public.comment_likes (
  comment_id uuid not null references public.comments (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

create table if not exists public.post_likes (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  actor_id uuid not null references public.profiles (id) on delete cascade,
  post_id uuid not null references public.posts (id) on delete cascade,
  comment_id uuid references public.comments (id) on delete cascade,
  type text not null check (type in ('post_like', 'post_comment', 'comment_reply', 'comment_like')),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (user_id <> actor_id)
);

create index if not exists posts_created_at_idx on public.posts (created_at desc);
create index if not exists posts_user_id_idx on public.posts (user_id);
create index if not exists comments_post_id_created_at_idx on public.comments (post_id, created_at);
create index if not exists comments_parent_comment_id_idx on public.comments (parent_comment_id);
create index if not exists comment_likes_comment_id_idx on public.comment_likes (comment_id);
create index if not exists post_likes_post_id_idx on public.post_likes (post_id);
create index if not exists notifications_user_id_created_at_idx on public.notifications (user_id, created_at desc);

alter table public.profiles enable row level security;
alter table public.posts enable row level security;
alter table public.comments enable row level security;
alter table public.comment_likes enable row level security;
alter table public.post_likes enable row level security;
alter table public.notifications enable row level security;

revoke all on public.profiles, public.posts, public.comments, public.comment_likes, public.post_likes from anon, authenticated;
revoke all on public.notifications from anon, authenticated;
grant select on public.profiles, public.posts, public.comments, public.comment_likes, public.post_likes to anon, authenticated;
grant update (display_name) on public.profiles to authenticated;
grant insert, update, delete on public.posts to authenticated;
grant insert, delete on public.comments to authenticated;
grant insert, delete on public.comment_likes to authenticated;
grant insert, delete on public.post_likes to authenticated;
grant select, update (read_at) on public.notifications to authenticated;

drop policy if exists "Profiles are publicly readable" on public.profiles;
create policy "Profiles are publicly readable" on public.profiles
  for select to anon, authenticated using (true);

drop policy if exists "Users update their own profile" on public.profiles;
create policy "Users update their own profile" on public.profiles
  for update to authenticated using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

drop policy if exists "Posts are publicly readable" on public.posts;
create policy "Posts are publicly readable" on public.posts
  for select to anon, authenticated using (true);

drop policy if exists "Signed-in users create their own posts" on public.posts;
create policy "Signed-in users create their own posts" on public.posts
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "Authors update their own posts" on public.posts;
create policy "Authors update their own posts" on public.posts
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Authors delete their own posts" on public.posts;
create policy "Authors delete their own posts" on public.posts
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Comments are publicly readable" on public.comments;
create policy "Comments are publicly readable" on public.comments
  for select to anon, authenticated using (true);

drop policy if exists "Signed-in users create their own comments" on public.comments;
create policy "Signed-in users create their own comments" on public.comments
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and (
      parent_comment_id is null
      or exists (
        select 1
        from public.comments parent
        where parent.id = comments.parent_comment_id
          and parent.post_id = comments.post_id
      )
    )
  );

drop policy if exists "Authors delete their own comments" on public.comments;
create policy "Authors delete their own comments" on public.comments
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Comment likes are publicly readable" on public.comment_likes;
create policy "Comment likes are publicly readable" on public.comment_likes
  for select to anon, authenticated using (true);

drop policy if exists "Signed-in users like comments as themselves" on public.comment_likes;
create policy "Signed-in users like comments as themselves" on public.comment_likes
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "Users remove their own comment likes" on public.comment_likes;
create policy "Users remove their own comment likes" on public.comment_likes
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Likes are publicly readable" on public.post_likes;
create policy "Likes are publicly readable" on public.post_likes
  for select to anon, authenticated using (true);

drop policy if exists "Signed-in users like as themselves" on public.post_likes;
create policy "Signed-in users like as themselves" on public.post_likes
  for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "Users remove their own likes" on public.post_likes;
create policy "Users remove their own likes" on public.post_likes
  for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users read their own notifications" on public.notifications;
create policy "Users read their own notifications" on public.notifications
  for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "Users mark their own notifications as read" on public.notifications;
create policy "Users mark their own notifications as read" on public.notifications
  for update to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-illustrations', 'post-illustrations', true, 4194304, array['image/png'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Signed-in users upload their own post illustrations" on storage.objects;
create policy "Signed-in users upload their own post illustrations" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'post-illustrations'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Users view their own illustration objects" on storage.objects;
create policy "Users view their own illustration objects" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'post-illustrations'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Users delete their own post illustrations" on storage.objects;
create policy "Users delete their own post illustrations" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'post-illustrations'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create or replace function public.create_profile_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  new_display_name text;
begin
  new_display_name := left(coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), nullif(split_part(coalesce(new.email, ''), '@', 1), ''), 'Anggota'), 32);
  if char_length(new_display_name) < 2 then
    new_display_name := 'Anggota';
  end if;
  insert into public.profiles (id, display_name)
  values (new.id, new_display_name)
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.create_profile_for_new_user() from public;

insert into public.profiles (id, display_name)
select users.id, case when char_length(names.display_name) < 2 then 'Anggota' else names.display_name end
from auth.users as users
cross join lateral (
  select left(coalesce(nullif(users.raw_user_meta_data ->> 'display_name', ''), nullif(split_part(coalesce(users.email, ''), '@', 1), ''), 'Anggota'), 32) as display_name
) as names
on conflict (id) do nothing;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
  after insert on auth.users
  for each row execute procedure public.create_profile_for_new_user();

create or replace function public.notify_post_like()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  recipient_id uuid;
begin
  select posts.user_id into recipient_id
  from public.posts
  where posts.id = new.post_id;

  if recipient_id is not null and recipient_id <> new.user_id then
    insert into public.notifications (user_id, actor_id, post_id, type)
    values (recipient_id, new.user_id, new.post_id, 'post_like');
  end if;
  return new;
end;
$$;

create or replace function public.notify_comment_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  post_author_id uuid;
  parent_author_id uuid;
begin
  select posts.user_id, parent.user_id
    into post_author_id, parent_author_id
  from public.posts
  left join public.comments as parent on parent.id = new.parent_comment_id
  where public.posts.id = new.post_id;

  if parent_author_id is not null and parent_author_id <> new.user_id then
    insert into public.notifications (user_id, actor_id, post_id, comment_id, type)
    values (parent_author_id, new.user_id, new.post_id, new.id, 'comment_reply');
  end if;

  if post_author_id is not null
    and post_author_id <> new.user_id
    and post_author_id is distinct from parent_author_id then
    insert into public.notifications (user_id, actor_id, post_id, comment_id, type)
    values (post_author_id, new.user_id, new.post_id, new.id, 'post_comment');
  end if;
  return new;
end;
$$;

create or replace function public.notify_comment_like()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  recipient_id uuid;
  target_post_id uuid;
begin
  select comments.user_id, comments.post_id
    into recipient_id, target_post_id
  from public.comments
  where comments.id = new.comment_id;

  if recipient_id is not null and recipient_id <> new.user_id then
    insert into public.notifications (user_id, actor_id, post_id, comment_id, type)
    values (recipient_id, new.user_id, target_post_id, new.comment_id, 'comment_like');
  end if;
  return new;
end;
$$;

revoke all on function public.notify_post_like() from public, anon, authenticated;
revoke all on function public.notify_comment_activity() from public, anon, authenticated;
revoke all on function public.notify_comment_like() from public, anon, authenticated;

drop trigger if exists notify_post_like_insert on public.post_likes;
create trigger notify_post_like_insert
  after insert on public.post_likes
  for each row execute procedure public.notify_post_like();

drop trigger if exists notify_comment_insert on public.comments;
create trigger notify_comment_insert
  after insert on public.comments
  for each row execute procedure public.notify_comment_activity();

drop trigger if exists notify_comment_like_insert on public.comment_likes;
create trigger notify_comment_like_insert
  after insert on public.comment_likes
  for each row execute procedure public.notify_comment_like();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'notifications'
    ) then
    execute 'alter publication supabase_realtime add table public.notifications';
  end if;
end;
$$;

