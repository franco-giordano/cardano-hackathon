create table public.campaign_requests (
  chain text not null,
  id uuid not null,
  request jsonb not null check (jsonb_typeof(request) = 'object'),
  draft_id uuid,
  created_at timestamptz not null default now(),
  primary key (chain, id)
);

alter table public.campaign_requests enable row level security;
revoke all on public.campaign_requests from public, anon, authenticated, service_role;
grant select, insert, update (draft_id) on public.campaign_requests to service_role;
