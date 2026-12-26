create table if not exists public.snapbook_users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  name text not null default '',
  password_hash text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.snapbook_cards (
  id text primary key,
  user_id uuid not null references public.snapbook_users(id) on delete cascade,
  url text not null,
  name text not null,
  platform text not null default 'web',
  summary text not null default '',
  emotion text not null default 'Saved 🔖',
  keywords jsonb not null default '[]'::jsonb,
  timestamps jsonb not null default '[]'::jsonb,
  user_note text not null default '',
  is_starred boolean not null default false,
  is_queued boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_snapbook_cards_user_created
  on public.snapbook_cards (user_id, created_at desc);

alter table public.snapbook_users enable row level security;
alter table public.snapbook_cards enable row level security;
