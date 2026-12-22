-- Esquema de Angelito Familiar.
-- Las tablas no tienen políticas de lectura/escritura para clientes públicos.
-- Solo la Edge Function usa la clave secreta del backend para acceder a ellas.

create extension if not exists pgcrypto;

create table if not exists public.angelito_events (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) <= 70),
  admin_hash text not null,
  status text not null default 'setup' check (status in ('setup', 'drawing', 'drawn')),
  created_at timestamptz not null default now(),
  drawn_at timestamptz
);

create table if not exists public.angelito_participants (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.angelito_events(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 70),
  wishlist text not null default '' check (char_length(wishlist) <= 600),
  invite_hash text,
  public_key jsonb,
  private_key_ciphertext text,
  private_key_iv text,
  private_key_salt text,
  result_ciphertext text,
  joined_at timestamptz,
  created_at timestamptz not null default now(),
  constraint participant_unique_name_per_event unique (event_id, name)
);

create table if not exists public.angelito_exclusions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null references public.angelito_events(id) on delete cascade,
  person_a uuid not null references public.angelito_participants(id) on delete cascade,
  person_b uuid not null references public.angelito_participants(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint exclusion_two_different_people check (person_a <> person_b),
  constraint exclusion_pair_unique unique (event_id, person_a, person_b)
);

create index if not exists angelito_participants_event_idx on public.angelito_participants(event_id);
create index if not exists angelito_exclusions_event_idx on public.angelito_exclusions(event_id);

alter table public.angelito_events enable row level security;
alter table public.angelito_participants enable row level security;
alter table public.angelito_exclusions enable row level security;

-- No crear políticas para anon/authenticated. La Edge Function se conecta con
-- la clave secreta del proyecto, que nunca se incluye en el sitio público.
revoke all on public.angelito_events from anon, authenticated;
revoke all on public.angelito_participants from anon, authenticated;
revoke all on public.angelito_exclusions from anon, authenticated;
