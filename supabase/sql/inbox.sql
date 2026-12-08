-- ===== Входящие сообщения бота (поддержка): всё, что не команда, пишется сюда (08.12.2026) =====
-- Админы (кто может отвечать /reply) — в таблице bot_admins; добавлять вручную в SQL Editor:
--   insert into bot_admins (tg, note) values (<telegram id>, 'имя');
-- Посмотреть входящие: select * from inbox_view;

create table if not exists public.bot_admins (tg bigint primary key, note text);
alter table public.bot_admins enable row level security;
revoke all on public.bot_admins from anon, authenticated;
grant all on public.bot_admins to service_role;

create table if not exists public.inbox (
  id          bigserial primary key,
  tg          bigint not null,
  name        text,
  username    text,
  body        text not null check (char_length(body) <= 4000),
  created_at  timestamptz not null default now(),
  answer      text,
  answered_at timestamptz,
  answered_by bigint
);
create index if not exists inbox_tg on public.inbox (tg, created_at);
alter table public.inbox enable row level security;
revoke all on public.inbox from anon, authenticated;
grant all on public.inbox to service_role;
grant usage, select on sequence public.inbox_id_seq to service_role;

create or replace function public.inbox_add(p_tg bigint, p_name text, p_username text, p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare nid bigint; n int;
begin
  insert into inbox (tg, name, username, body) values (p_tg, left(p_name, 60), left(p_username, 40), left(coalesce(p_body, ''), 4000)) returning id into nid;
  select count(*) into n from inbox where tg = p_tg and created_at > now() - interval '1 day';
  return jsonb_build_object('id', nid, 'n', n, 'admins', (select coalesce(jsonb_agg(tg), '[]'::jsonb) from bot_admins));
end $$;

create or replace function public.inbox_reply(p_admin bigint, p_id bigint, p_text text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare who bigint;
begin
  if not exists (select 1 from bot_admins where tg = p_admin) then return jsonb_build_object('error', 'not_admin'); end if;
  update inbox set answer = left(p_text, 4000), answered_at = now(), answered_by = p_admin where id = p_id returning tg into who;
  if who is null then return jsonb_build_object('error', 'not_found'); end if;
  return jsonb_build_object('ok', true, 'tg', who);
end $$;

create or replace view public.inbox_view as
select id, created_at, tg, name, username, body, answer, answered_at from public.inbox order by id desc;
revoke all on public.inbox_view from anon, authenticated;

revoke all on function public.inbox_add(bigint, text, text, text), public.inbox_reply(bigint, bigint, text) from public, anon, authenticated;
grant execute on function public.inbox_add(bigint, text, text, text), public.inbox_reply(bigint, bigint, text) to service_role;
