-- Opening drafts precede the corresponding campaign.
create table public.transaction_drafts (
  id uuid primary key,
  chain text not null,
  campaign_id text not null,
  operation text not null check (operation in ('open','contribute','settle','claim','redeem')),
  stage text not null check (stage in ('payer','merchant','submitting','submitted')),
  merchant text not null,
  amount text,
  tx jsonb not null,
  publication jsonb,
  expires_at timestamptz not null,
  version integer not null default 0 check (version >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (stage <> 'merchant' or operation = 'redeem')
);
create index drafts_expiry on public.transaction_drafts (chain, stage, expires_at);
create trigger drafts_updated before update on public.transaction_drafts
for each row execute function public.touch_updated_at();

alter table public.transaction_drafts enable row level security;
revoke all on public.transaction_drafts from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.transaction_drafts to service_role;
