-- ============================================================================
-- Migration 12 (AI customer service assistant) — sessions, messages, enquiry refs.
-- The AI chat assistant is the first point of contact for vehicle questions,
-- prices, availability, delivery, payment and reservation enquiries.
-- Conversations are stored in ai_sessions + ai_session_messages; AI-collected
-- enquiries are saved in enquiries with a reference_id.
-- Idempotent and safe to re-run.
-- ============================================================================

create table if not exists public.ai_sessions (
  id bigint generated always as identity primary key,
  session_token text not null unique,
  vehicle_id bigint references public.vehicles (id) on delete set null,
  status text not null default 'active',              -- active | escalated | closed
  customer_name text default '',
  customer_email text default '',
  first_message text default '',
  reference_id text default '',
  admin_note text default '',
  corrected_by text default '',
  escalated boolean not null default false,
  human_requested boolean not null default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
create index if not exists ai_sessions_status_idx on public.ai_sessions (status, created_at desc);

create table if not exists public.ai_session_messages (
  id bigint generated always as identity primary key,
  session_id bigint not null references public.ai_sessions (id) on delete cascade,
  direction text not null,                            -- customer | ai | admin_note
  body_text text not null default '',
  corrected_by text default '',
  created_at timestamptz default now()
);
create index if not exists ai_session_messages_session_idx on public.ai_session_messages (session_id, created_at asc);

alter table public.enquiries add column if not exists reference_id text;

-- ============================================================================
-- End of migration 12.
-- ============================================================================
