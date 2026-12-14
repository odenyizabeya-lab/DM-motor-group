-- ============================================================================
-- MIGRATION 15 - WorldFront.News integration (automatic automotive news)
-- File: 00015_news_integration.sql
--
-- Run AFTER 00014_vehicle_status_check.sql (or the latest prior migration).
-- Idempotent and safe to re-run.
--
-- Design (mirrors 00010 YouTube automation):
--   * news_settings      — ONE row (id = 1): integration on/off, pause,
--                          auto-publish request flag, WorldFront base URL.
--                          The shared webhook secret is NOT here (it lives in
--                          the service-role-only ai_secrets table, key
--                          'worldfront_webhook_secret', set from the admin
--                          News panel).
--   * news_publications  — one active row per vehicle in practice: every
--                          push to WorldFront.News and its result. The
--                          UNIQUE partial index on in-flight rows blocks
--                          concurrent pushes for the same vehicle.
--   * vehicles.news_article_url — the public WorldFront article URL, shown
--                          on the listing page as "featured on WorldFront".
-- Workers/Pages + service role only; no anon access.
-- ============================================================================

create table if not exists public.news_settings (
  id            smallint primary key default 1 check (id = 1),
  enabled       boolean not null default false,
  paused        boolean not null default false,
  auto_publish  boolean not null default false,  -- request immediate publish (WorldFront admin setting is authoritative)
  wf_base_url   text    not null default 'https://www.worldfront.news',
  last_run_at   timestamptz,
  last_error    text,
  updated_at    timestamptz not null default now()
);

insert into public.news_settings (id) values (1) on conflict (id) do nothing;

create table if not exists public.news_publications (
  id             bigint generated always as identity primary key,
  vehicle_id     bigint not null references public.vehicles (id) on delete cascade,
  slug           text   not null,
  article_title  text   not null default '',
  article_url    text,
  article_slug   text,
  wf_status      text,             -- World's article status: draft | published | removed
  status         text not null default 'queued'
                 check (status in ('queued', 'sending', 'sent', 'failed', 'skipped')),
  payload_hash   text,
  attempts       smallint not null default 0,
  error_message  text,
  published_at   timestamptz,      -- first successful push
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

-- A vehicle may only have ONE in-flight push at a time.
create unique index if not exists news_publications_inflight_uidx
  on public.news_publications (vehicle_id)
  where status in ('queued', 'sending');

create index if not exists news_publications_status_idx
  on public.news_publications (status, created_at desc);
create index if not exists news_publications_vehicle_idx
  on public.news_publications (vehicle_id, created_at desc);

-- Backlink target shown on the public listing page.
alter table public.vehicles
  add column if not exists news_article_url text;

alter table public.news_settings      enable row level security;
alter table public.news_publications  enable row level security;

-- No public policies on purpose: service role only (same as YouTube tables).
