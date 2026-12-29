insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('destination-images', 'destination-images', true, 10485760, array['image/jpeg','image/png','image/webp']),
  ('tour-package-images', 'tour-package-images', true, 10485760, array['image/jpeg','image/png','image/webp']),
  ('gallery-images', 'gallery-images', true, 10485760, array['image/jpeg','image/png','image/webp']),
  ('blog-images', 'blog-images', true, 10485760, array['image/jpeg','image/png','image/webp']),
  ('company-assets', 'company-assets', true, 10485760, array['image/jpeg','image/png','image/webp','image/svg+xml']),
  ('customer-avatars', 'customer-avatars', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update
set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy "Public read for public image buckets"
on storage.objects for select
using (
  bucket_id in (
    'destination-images',
    'tour-package-images',
    'gallery-images',
    'blog-images',
    'company-assets'
  )
);

create policy "Admins manage public image buckets"
on storage.objects for all
using (
  public.is_admin()
  and bucket_id in (
    'destination-images',
    'tour-package-images',
    'gallery-images',
    'blog-images',
    'company-assets'
  )
)
with check (
  public.is_admin()
  and bucket_id in (
    'destination-images',
    'tour-package-images',
    'gallery-images',
    'blog-images',
    'company-assets'
  )
);

create policy "Customers read their own avatars"
on storage.objects for select
using (
  bucket_id = 'customer-avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy "Customers manage their own avatars"
on storage.objects for all
using (
  bucket_id = 'customer-avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
)
with check (
  bucket_id = 'customer-avatars'
  and (storage.foldername(name))[1] = auth.uid()::text
);
