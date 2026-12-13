begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

select ok(not has_table_privilege('anon', 'public.campaigns', 'SELECT'), 'anon cannot read campaigns');
select ok(not has_table_privilege('authenticated', 'public.transaction_drafts', 'SELECT'), 'authenticated cannot read drafts');
select ok(not has_table_privilege('anon', 'public.transaction_submissions', 'INSERT'), 'anon cannot insert submissions');
select ok(not has_function_privilege('anon', 'public.touch_updated_at()', 'EXECUTE'), 'anon cannot call trigger function');
select ok(not has_function_privilege('authenticated', 'public.touch_updated_at()', 'EXECUTE'), 'authenticated cannot call trigger function');
select ok(not has_column_privilege('service_role', 'public.campaigns', 'deployment', 'UPDATE'), 'deployment is immutable through the API');
select is((select count(*) from pg_class where oid in (
  'public.campaigns'::regclass, 'public.transaction_drafts'::regclass, 'public.transaction_submissions'::regclass
) and relrowsecurity), 3::bigint, 'RLS enabled on all three tables');

select lives_ok($$insert into public.campaigns (chain, id, deployment, shop, neighborhood, purpose, photo_alt)
values ('preprod', 'cafe', '{}', '', '', '', ''), ('devnet-1', 'cafe', '{}', '', '', '', '')$$, 'slug can recur across chains');
select throws_ok($$insert into public.campaigns (chain, id, deployment, shop, neighborhood, purpose, photo_alt)
values ('preprod', 'cafe', '{}', '', '', '', '')$$, '23505', null, 'slug is unique per chain');
select lives_ok($$insert into public.transaction_drafts (id, chain, campaign_id, operation, stage, merchant, tx, expires_at)
values (gen_random_uuid(), 'preprod', 'unpublished', 'open', 'payer', '', '{}', now())$$, 'opening draft can precede a campaign');
select lives_ok($$insert into public.transaction_drafts (id, chain, campaign_id, operation, stage, merchant, tx, expires_at)
select gen_random_uuid(), 'preprod', 'cafe', operation, 'payer', '', '{}', now()
from (values ('cancel'), ('activate'), ('refund')) as operations(operation)$$, 'cancellation, activation and refund drafts are accepted');
select throws_ok($$insert into public.transaction_drafts (id, chain, campaign_id, operation, stage, merchant, tx, expires_at)
values (gen_random_uuid(), 'preprod', 'cafe', 'invalid', 'payer', '', '{}', now())$$, '23514', null, 'invalid draft operation is rejected');
select throws_ok($$insert into public.transaction_drafts (id, chain, campaign_id, operation, stage, merchant, tx, expires_at)
values (gen_random_uuid(), 'preprod', 'cafe', 'redeem', 'invalid', '', '{}', now())$$, '23514', null, 'invalid draft stage is rejected');
select throws_ok($$insert into public.transaction_submissions (chain, tx_hash, campaign_id, draft_id, status)
values ('preprod', repeat('a', 64), 'cafe', gen_random_uuid(), 'invalid')$$, '23514', null, 'invalid submission status is rejected');
select throws_ok($$insert into public.transaction_submissions (chain, tx_hash, campaign_id, draft_id, status)
values ('preprod', repeat('a', 64), 'cafe', gen_random_uuid(), 'included')$$, '23514', null, 'inclusion requires a confirmation time');

select ok(not has_table_privilege('anon', 'public.campaign_requests', 'SELECT'), 'anon cannot read pending requests');
select ok(not has_column_privilege('service_role', 'public.campaign_requests', 'request', 'UPDATE'), 'signed request terms are immutable');
select ok(has_column_privilege('service_role', 'public.campaign_requests', 'draft_id', 'UPDATE'), 'the platform can attach an approval');

select * from finish();
rollback;
