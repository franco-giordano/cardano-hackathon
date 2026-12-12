-- Submission history survives draft cleanup.
create table public.transaction_submissions (
  chain text not null,
  tx_hash text not null check (tx_hash ~ '^[0-9a-f]{64}$'),
  campaign_id text not null,
  draft_id uuid not null,
  status text not null check (status in ('submitting','submitted','included','failed')),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  primary key (chain, tx_hash),
  check ((status in ('included','failed')) = (confirmed_at is not null))
);
create index submissions_status on public.transaction_submissions (chain, status);
create index submissions_confirmed on public.transaction_submissions (chain, campaign_id)
  where confirmed_at is not null;

alter table public.transaction_submissions enable row level security;
revoke all on public.transaction_submissions from public, anon, authenticated, service_role;
grant select, insert, update on public.transaction_submissions to service_role;
