-- Only for an isolated, disposable test database, never one that serves a deployment: it writes to
-- and deletes from Storage's metadata directly, and commits.
--
-- Two-session checks.
--
-- 1. Run the setup below once, as postgres.
-- 2. For each case: select checks.reset(); then run line A in one psql session and line B in a
--    second one. "Waits" means B gives no answer yet. Commit A, then B, and compare with
--    select * from checks.state();
-- 3. Finish with the cleanup at the end.

-- Setup
create schema checks;
create function checks.id(n integer) returns uuid language sql immutable as
  $$ select ('d0000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function checks.photo(n integer) returns text language sql immutable as
  $$ select checks.id(n) || '.jpg' $$;

-- Accounts 1 (giver), 2 and 3 (finders). Posting 10 has items 21 and 22 and group photo 31; photos
-- 32 to 34 are unused. Posting 11 has items 41 to 50, of which finder 2 has reported the last 9.
create function checks.clear() returns void language plpgsql as $$
begin
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from auth.users where id in (checks.id(1), checks.id(2), checks.id(3));
  delete from storage.objects where bucket_id = 'posting-images' and name like 'd0000000-0000-4000-8000-%';
end;
$$;
create function checks.reset() returns void language plpgsql as $$
begin
  perform checks.clear();
  insert into auth.users (id) values (checks.id(1)), (checks.id(2)), (checks.id(3));
  insert into storage.objects (bucket_id, name, owner_id)
  select 'posting-images', checks.photo(n), checks.id(1) from generate_series(31, 34) as n;
  insert into public.postings (id, owner_id, pickup_location, group_photo_path)
  select checks.id(n), checks.id(1),
    extensions.st_setsrid(extensions.st_makepoint(0, 0), 4326)::extensions.geography,
    case when n = 10 then checks.photo(31) end
  from generate_series(10, 11) as n;
  insert into public.posting_photo_references
  select id, checks.id(10) from storage.objects where name = checks.photo(31);
  insert into public.posting_items (id, posting_id, title)
  select checks.id(n), checks.id(case when n < 40 then 10 else 11 end), 'Item ' || n
  from unnest(array[21, 22] || array(select generate_series(41, 50))) as n;
  insert into public.collection_reports (id, item_id, reporter_id, send_thanks)
  select checks.id(n + 100), checks.id(n), checks.id(2), false from generate_series(42, 50) as n;
  insert into public.ai_analysis_usage values (checks.id(1), (now() at time zone 'utc')::date, 9);
end;
$$;

-- Acts as an account until the transaction ends.
create function checks.act(n integer) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', checks.id(n), 'role', 'authenticated')::text, true);
  perform set_config('storage.allow_delete_query', 'true', true);
  perform set_config('role', 'authenticated', true);
end;
$$;
grant usage on schema checks to authenticated;

create function checks.state(out postings bigint, out items text, out reports bigint, out photo text, out photo_references bigint)
language sql as $$
  select
    (select count(*) from public.postings where owner_id = checks.id(1)),
    (select string_agg(title || ' ' || status, ', ' order by id) from public.posting_items where posting_id = checks.id(10)),
    (select count(*) from public.collection_reports where dismissed_at is null and item_id < checks.id(42)),
    (select right(group_photo_path, 6) from public.postings where id = checks.id(10)),
    (select count(*) from public.posting_photo_references as r join public.postings as p on p.id = r.posting_id where p.owner_id = checks.id(1))
$$;

-- Cases

-- 1. Two finders, one item. B waits, then 55000. One report.
-- A: begin; select checks.act(3); select * from public.report_collection(checks.id(21));
-- B: begin; select checks.act(2); select * from public.report_collection(checks.id(21));

-- 2. One finder reports twice at once. B waits, then returns A's report. One report.
-- A: begin; select checks.act(3); select * from public.report_collection(checks.id(21));
-- B: begin; select checks.act(3); select * from public.report_collection(checks.id(21));

-- 3. Report, then taken. B waits, then succeeds: taken, one report.
-- A: begin; select checks.act(3); select * from public.report_collection(checks.id(21));
-- B: begin; select checks.act(1); select public.mark_item_taken(checks.id(21));

-- 4. Taken, then report. B waits, then 55000. No report.
-- A: begin; select checks.act(1); select public.mark_item_taken(checks.id(21));
-- B: begin; select checks.act(3); select * from public.report_collection(checks.id(21));

-- 5. Taken twice. B waits, then 55000.
-- A: begin; select checks.act(1); select public.mark_item_taken(checks.id(21));
-- B: begin; select checks.act(1); select public.mark_item_taken(checks.id(21));

-- 6. Report, then withdrawal. B waits, then deletes the posting with its report.
-- A: begin; select checks.act(3); select * from public.report_collection(checks.id(21));
-- B: begin; select checks.act(1); delete from public.postings where id = checks.id(10);

-- 7. Withdrawal, then report. B waits, then P0002.
-- A: begin; select checks.act(1); delete from public.postings where id = checks.id(10);
-- B: begin; select checks.act(3); select * from public.report_collection(checks.id(21));

-- 8. The tenth and eleventh report of one finder. B waits, then 54000. One report.
-- A: begin; select checks.act(2); select * from public.report_collection(checks.id(41));
-- B: begin; select checks.act(2); select * from public.report_collection(checks.id(21));

-- 9. Two dismissals. B waits, then both return true.
-- A: begin; select checks.act(1); select public.dismiss_collection_report(checks.id(142));
-- B: begin; select checks.act(1); select public.dismiss_collection_report(checks.id(142));

-- 10. Dismissal, then another finder's report. B is refused at once with 55000, since A isn't committed.
-- A: begin; select checks.act(1); select public.dismiss_collection_report(checks.id(142));
-- B: begin; select checks.act(3); select * from public.report_collection(checks.id(42));

-- 11. The same posting published twice. B waits, then returns the same id. 3 postings.
-- A: begin; select checks.act(1); select public.create_posting(checks.id(12), 0, 0, null, false, checks.photo(32), '[{"title":"New"}]');
-- B: begin; select checks.act(1); select public.create_posting(checks.id(12), 0, 0, null, false, checks.photo(32), '[{"title":"New"}]');

-- 12. One photo in two postings. B waits, then 23505. 3 postings.
-- A: begin; select checks.act(1); select public.create_posting(checks.id(12), 0, 0, null, false, checks.photo(32), '[{"title":"New"}]');
-- B: begin; select checks.act(1); select public.create_posting(checks.id(13), 0, 0, null, false, checks.photo(32), '[{"title":"New"}]');

-- 13. Photo deleted, then published. B waits, then 23503. 2 postings.
-- A: begin; select checks.act(1); delete from storage.objects where name = checks.photo(32);
-- B: begin; select checks.act(1); select public.create_posting(checks.id(12), 0, 0, null, false, checks.photo(32), '[{"title":"New"}]');

-- 14. Photo published, then deleted. B waits, then 23503 or 23001. 3 postings.
-- A: begin; select checks.act(1); select public.create_posting(checks.id(12), 0, 0, null, false, checks.photo(32), '[{"title":"New"}]');
-- B: begin; select checks.act(1); delete from storage.objects where name = checks.photo(32);

-- 15. Taken, then edited. B waits, then 55000. The title is unchanged.
-- A: begin; select checks.act(1); select public.mark_item_taken(checks.id(21));
-- B: begin; select checks.act(1); select public.update_posting(checks.id(10), '{"pickup_address":"New"}', jsonb_build_array(jsonb_build_object('id', checks.id(21), 'title', 'Edited', 'description', null)));

-- 16. Edited, then taken. B waits, then succeeds: "Edited taken".
-- A: begin; select checks.act(1); select public.update_posting(checks.id(10), '{}', jsonb_build_array(jsonb_build_object('id', checks.id(21), 'title', 'Edited', 'description', null)));
-- B: begin; select checks.act(1); select public.mark_item_taken(checks.id(21));

-- 17. Taken, then a new group photo. B waits, then 55000. Photo 31 stays.
-- A: begin; select checks.act(1); select public.mark_item_taken(checks.id(22));
-- B: begin; select checks.act(1); select public.update_posting(checks.id(10), jsonb_build_object('group_photo_path', checks.photo(32), 'replaced_group_photo_path', checks.photo(31)), '[]');

-- 18. A new group photo, then taken. B waits, then succeeds. Photo 32 is shown.
-- A: begin; select checks.act(1); select public.update_posting(checks.id(10), jsonb_build_object('group_photo_path', checks.photo(32), 'replaced_group_photo_path', checks.photo(31)), '[]');
-- B: begin; select checks.act(1); select public.mark_item_taken(checks.id(22));

-- 19. Edited, then withdrawn. B waits, then deletes the posting.
-- A: begin; select checks.act(1); select public.update_posting(checks.id(10), '{"pickup_address":"New"}', '[]');
-- B: begin; select checks.act(1); delete from public.postings where id = checks.id(10);

-- 20. Withdrawn, then edited. B waits, then P0002.
-- A: begin; select checks.act(1); delete from public.postings where id = checks.id(10);
-- B: begin; select checks.act(1); select public.update_posting(checks.id(10), '{"pickup_address":"New"}', '[]');

-- 21. Two replacements of the same photo. B waits, then 55000. Photo 32 is shown, one reference.
-- A: begin; select checks.act(1); select public.update_posting(checks.id(10), jsonb_build_object('group_photo_path', checks.photo(32), 'replaced_group_photo_path', checks.photo(31)), '[]');
-- B: begin; select checks.act(1); select public.update_posting(checks.id(10), jsonb_build_object('group_photo_path', checks.photo(33), 'replaced_group_photo_path', checks.photo(31)), '[]');

-- 22. The same replacement sent twice. B waits, then succeeds. Photo 32 is shown, one reference.
-- A: begin; select checks.act(1); select public.update_posting(checks.id(10), jsonb_build_object('group_photo_path', checks.photo(32), 'replaced_group_photo_path', checks.photo(31)), '[]');
-- B: begin; select checks.act(1); select public.update_posting(checks.id(10), jsonb_build_object('group_photo_path', checks.photo(32), 'replaced_group_photo_path', checks.photo(31)), '[]');

-- 23. New photo uploaded, deleted while it replaces another. B waits, then 23503. Photo 31 stays.
-- A: begin; select checks.act(1); delete from storage.objects where name = checks.photo(32);
-- B: begin; select checks.act(1); select public.update_posting(checks.id(10), jsonb_build_object('group_photo_path', checks.photo(32), 'replaced_group_photo_path', checks.photo(31)), '[]');

-- 24. Two text edits. B waits, then wins, as Version 1 accepts: "Second available".
-- A: begin; select checks.act(1); select public.update_posting(checks.id(10), '{}', jsonb_build_array(jsonb_build_object('id', checks.id(21), 'title', 'First', 'description', null)));
-- B: begin; select checks.act(1); select public.update_posting(checks.id(10), '{}', jsonb_build_array(jsonb_build_object('id', checks.id(21), 'title', 'Second', 'description', null)));

-- 25. The tenth and eleventh AI analysis. B waits, then 54000. Never calls the model.
-- A: begin; select checks.act(1); select public.consume_ai_analysis();
-- B: begin; select checks.act(1); select public.consume_ai_analysis();

-- Cleanup
select checks.clear();
drop schema checks cascade;
