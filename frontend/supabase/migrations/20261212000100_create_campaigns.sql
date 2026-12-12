create function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end;
$$;

create table public.campaigns (
  chain text not null,
  id text not null check (id ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  deployment jsonb not null check (jsonb_typeof(deployment) = 'object'),
  shop text not null,
  neighborhood text not null,
  purpose text not null,
  photo text,
  photo_alt text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (chain, id)
);

create trigger campaigns_updated before update on public.campaigns
for each row execute function public.touch_updated_at();

alter table public.campaigns enable row level security;
revoke all on public.campaigns from public, anon, authenticated, service_role;
grant select, insert, update (shop, neighborhood, purpose, photo, photo_alt)
  on public.campaigns to service_role;
revoke execute on function public.touch_updated_at() from public, anon, authenticated;
grant execute on function public.touch_updated_at() to service_role;
