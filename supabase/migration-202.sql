-- People can delete their own photo submission files (a cancelled photo,
-- or one replaced by a newer one).
create policy "clear own submission" on storage.objects for delete to authenticated
  using (bucket_id = 'photo-submissions' and (storage.foldername(name))[1] = auth.uid()::text);
