alter table public.transaction_drafts
  drop constraint transaction_drafts_operation_check,
  add constraint transaction_drafts_operation_check
    check (operation in ('open', 'contribute', 'settle', 'cancel', 'activate', 'refund', 'claim', 'redeem'));
