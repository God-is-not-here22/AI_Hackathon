create extension if not exists pgcrypto;

create table if not exists public.sessions (
  session_id uuid primary key default gen_random_uuid(),
  language text not null,
  district text,
  latitude double precision,
  longitude double precision,
  created_at timestamptz not null default now()
);

create table if not exists public.interactions (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.sessions(session_id) on delete cascade,
  raw_text text,
  clean_text text,
  tags text[] not null default '{}',
  need_image boolean,
  eye_abnormal boolean,
  eye_confidence double precision,
  skin_abnormal boolean,
  skin_confidence double precision,
  pain_level text,
  duration text,
  worsening boolean,
  danger_signs text[] not null default '{}',
  daily_activity_affected boolean,
  urgency text,
  score integer,
  asha_message text,
  created_at timestamptz not null default now()
);

