insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('campaign-images', 'campaign-images', true, 4194304, array['image/webp']);

alter table public.campaigns
  add column gallery jsonb not null default '[]'::jsonb
    check (jsonb_typeof(gallery) = 'array' and jsonb_array_length(gallery) <= 8),
  add column gallery_revision uuid;

grant update (gallery, gallery_revision) on public.campaigns to service_role;
