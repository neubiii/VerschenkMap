-- Access to the posting-images bucket, which supabase/config.jsonc declares (public, JPEG/PNG/WebP,
-- 5 MiB) and `supabase seed buckets` provisions. Being public, its photos download by URL without a
-- policy; uploading, listing, copying and deleting still go through the policies below.

-- RLS is already enabled on storage.objects, which Supabase owns, so only policies are added here.
-- Policies are permissive and combine with OR, so each one is limited to this bucket.

-- Paths are a random UUID with an image extension at the bucket root: unguessable, unique, and
-- free of user ids and original file names, because photo paths are public. The posting decides
-- whether a photo is the group photo or an item's, so the path doesn't.
create policy "Signed-in users can upload posting images"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'posting-images'
    and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp)$'
  );

-- Deletes, listing and copying need a select policy too. Limiting it to the owner keeps everyone
-- else from listing the bucket or copying its objects.
create policy "Owners can read their posting images"
  on storage.objects for select to authenticated
  using (bucket_id = 'posting-images' and owner_id = (select auth.uid()::text));

-- Until postings reference photos, owners may delete any of their uploads. The create_posting
-- migration must replace this policy so that photos of existing postings can't be deleted;
-- otherwise their public path is free again for anyone to upload a different image to.
create policy "Owners can delete their posting images"
  on storage.objects for delete to authenticated
  using (bucket_id = 'posting-images' and owner_id = (select auth.uid()::text));

-- No update policy: an upload can't overwrite (upsert) or move an existing object, so a published
-- photo path keeps pointing at the image it was published with.
