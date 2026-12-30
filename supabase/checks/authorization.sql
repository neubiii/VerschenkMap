-- Only for an isolated, disposable test database, never one that serves a deployment: it writes to
-- Storage's metadata directly.
--
-- Checks permissions, privacy and input rules as guest, giver and finder. Creates its own data and
-- rolls everything back. Run it with psql as postgres; every row must say ok.
begin;

create temp table results (n serial, ok boolean, check_name text, expected text, got text) on commit drop;

-- who: null for a guest. expected: a pattern for the first value or the SQLSTATE.
create function pg_temp.expect(check_name text, who uuid, statement text, expected text)
returns void language plpgsql as $$
declare
  got text;
begin
  begin
    perform set_config(
      'request.jwt.claims',
      case when who is null then '' else json_build_object('sub', who, 'role', 'authenticated')::text end,
      true
    );
    perform set_config('role', case when who is null then 'anon' else 'authenticated' end, true);
    execute statement into got;
    perform set_config('role', 'none', true);
  exception when others then
    got := sqlstate;
  end;
  insert into results (ok, check_name, expected, got)
  values (coalesce(got, 'null') ~ ('^(' || expected || ')$'), check_name, expected, coalesce(got, 'null'));
end;
$$;

do $$
declare
  giver constant uuid := 'c0000000-0000-4000-8000-000000000001';
  finder constant uuid := 'c0000000-0000-4000-8000-000000000002';
  other constant uuid := 'c0000000-0000-4000-8000-000000000003';
  hidden constant uuid := 'c0000000-0000-4000-8000-000000000011';
  named constant uuid := 'c0000000-0000-4000-8000-000000000012';
  missing constant uuid := 'c0000000-0000-4000-8000-000000000099';
  photo constant text := 'c0000000-0000-4000-8000-0000000000a1.jpg';
  spare constant text := 'c0000000-0000-4000-8000-0000000000a2.jpg';
  spare2 constant text := 'c0000000-0000-4000-8000-0000000000a3.jpg';
  foreign_photo constant text := 'c0000000-0000-4000-8000-0000000000b1.jpg';
  item uuid;
  taken uuid;
  named_item uuid;
  report uuid;
  name text;
  call text;
  create_call constant text :=
    'select public.create_posting(%L, %s, 0, null, false, %L, %L)';
  edit_call constant text := 'select public.update_posting(%L, %L, %L)';
begin
  insert into auth.users (id) values (giver), (finder), (other);
  insert into public.profiles values (giver, 'Giver');
  insert into storage.objects (bucket_id, name, owner_id) values
    ('posting-images', photo, giver), ('posting-images', spare, giver),
    ('posting-images', spare2, giver), ('posting-images', foreign_photo, finder);

  -- Publishing
  perform pg_temp.expect('giver publishes anonymously', giver, format(create_call, hidden, 0, photo,
    '[{"title":"One"},{"title":"Two"},{"title":"Three"}]'), hidden::text);
  perform pg_temp.expect('giver publishes with a name', giver, format(
    'select public.create_posting(%L, 0, 0, null, true, null, %L)', named, '[{"title":"Named"}]'),
    named::text);
  perform pg_temp.expect('same id again returns the posting', giver,
    format(create_call, hidden, 0, null, '[{"title":"Other"}]'), hidden::text);
  perform pg_temp.expect('another account can’t use the id', finder,
    format(create_call, hidden, 0, null, '[{"title":"X"}]'), '23505');
  perform pg_temp.expect('publish with a foreign photo', giver,
    format(create_call, missing, 0, foreign_photo, '[{"title":"X"}]'), '23503');
  perform pg_temp.expect('publish with a used photo', giver,
    format(create_call, missing, 0, photo, '[{"title":"X"}]'), '23505');
  perform pg_temp.expect('publish with group and item photo', giver,
    format(create_call, missing, 0, spare, format('[{"title":"X","photo_path":"%s"}]', spare2)), '22023');
  perform pg_temp.expect('publish without items', giver, format(create_call, missing, 0, null, '[]'), '22023');
  perform pg_temp.expect('publish 11 items', giver, format(create_call, missing, 0, null,
    (select jsonb_agg('{"title":"X"}'::jsonb) from generate_series(1, 11))), '22023');
  perform pg_temp.expect('publish an unknown field', giver,
    format(create_call, missing, 0, null, '[{"title":"X","status":"taken"}]'), '22023');
  perform pg_temp.expect('publish a blank title', giver,
    format(create_call, missing, 0, null, '[{"title":" "}]'), '23514');
  perform pg_temp.expect('publish an 81-character title', giver,
    format(create_call, missing, 0, null, format('[{"title":"%s"}]', repeat('x', 81))), '23514');
  perform pg_temp.expect('publish at latitude 91', giver,
    format(create_call, missing, 91, null, '[{"title":"X"}]'), '22023');
  perform pg_temp.expect('show a name without a profile', finder, format(
    'select public.create_posting(%L, 0, 0, null, true, null, %L)', missing, '[{"title":"X"}]'), '22023');

  select id into item from public.posting_items where posting_id = hidden and sort_order = 0;
  select id into taken from public.posting_items where posting_id = hidden and sort_order = 1;
  select id into named_item from public.posting_items where posting_id = named;

  -- Guests
  foreach name in array array['profiles', 'postings', 'posting_items', 'collection_reports',
    'saved_postings', 'posting_photo_references', 'ai_analysis_usage']
  loop
    perform pg_temp.expect('guest reads ' || name, null, 'select count(*) from public.' || name, '42501');
    perform pg_temp.expect('guest deletes from ' || name, null, 'delete from public.' || name, '42501');
  end loop;
  foreach call in array array[
    format(create_call, missing, 0, null, '[{"title":"X"}]'), format(edit_call, hidden, '{}', '[]'),
    format('select public.mark_item_taken(%L)', item), format('select public.report_collection(%L)', item),
    format('select public.dismiss_collection_report(%L)', missing), 'select public.my_saved_postings()',
    'select public.my_collected_items()', 'select public.consume_ai_analysis()']
  loop
    perform pg_temp.expect('guest calls ' || split_part(split_part(call, '.', 2), '(', 1), null, call, '42501');
  end loop;
  perform pg_temp.expect('guest lists photos', null, 'select count(*) from storage.objects', '0|42501');
  perform pg_temp.expect('guest uploads', null,
    'insert into storage.objects (bucket_id, name) values (''posting-images'', gen_random_uuid() || ''.jpg'')', '42501');
  perform pg_temp.expect('guest sees both postings', null,
    'select count(*) from public.nearby_postings(0, 0, 100)', '2');
  perform pg_temp.expect('names: only the one shown', null,
    'select string_agg(coalesce(display_name, ''-''), '','' order by display_name) from public.nearby_postings(0, 0, 100)',
    'Giver,-');
  perform pg_temp.expect('no account id in the public answer', null, format(
    'select count(*) from public.nearby_postings(0, 0, 100) as p where p::text ~ %L', giver), '0');
  perform pg_temp.expect('search radius above 5 km', null,
    'select count(*) from public.nearby_postings(0, 0, 5001)', '22023');

  -- Collection and its privacy
  perform pg_temp.expect('finder reports', finder,
    format('select report_dismissed from public.report_collection(%L, true)', item), 'false');
  perform pg_temp.expect('repeated report keeps the first answer', finder,
    format('select saved_send_thanks from public.report_collection(%L, false)', item), 'true');
  select id into report from public.collection_reports where item_id = item;
  perform pg_temp.expect('second finder is refused', other,
    format('select public.report_collection(%L)', item), '55000');
  perform pg_temp.expect('giver can’t report an own item', giver,
    format('select public.report_collection(%L)', taken), '23514');
  perform pg_temp.expect('missing item', finder, format('select public.report_collection(%L)', missing), 'P0002');
  perform pg_temp.expect('giver reads the report', giver, 'select count(id) from public.collection_reports', '1');
  perform pg_temp.expect('giver can’t read who reported', giver,
    'select reporter_id from public.collection_reports', '42501');
  perform pg_temp.expect('finder can’t read reports', finder, 'select count(id) from public.collection_reports', '0');
  perform pg_temp.expect('history: own, without the hidden name', finder,
    'select string_agg(title || coalesce(display_name, ''-''), '','') from public.my_collected_items()', 'One-');
  perform pg_temp.expect('history of others stays private', other, 'select count(*) from public.my_collected_items()', '0');
  perform pg_temp.expect('reported item isn’t listed', null,
    'select sum(jsonb_array_length(items)) from public.nearby_postings(0, 0, 100)', '3');

  -- Saved postings
  perform pg_temp.expect('finder saves', finder, format(
    'insert into public.saved_postings (posting_id) values (%L) returning posting_id', named), named::text);
  perform pg_temp.expect('saving for another account', finder, format(
    'insert into public.saved_postings (user_id, posting_id) values (%L, %L)', other, named), '42501');
  perform pg_temp.expect('others don’t see it', other, 'select count(*) from public.saved_postings', '0');
  perform pg_temp.expect('nor does the giver', giver, 'select count(*) from public.my_saved_postings()', '0');
  perform pg_temp.expect('others can’t remove it', other,
    'with d as (delete from public.saved_postings returning 1) select count(*) from d', '0');

  -- Another account
  foreach name in array array['profiles', 'postings', 'posting_items'] loop
    perform pg_temp.expect('finder reads giver’s ' || name, finder, 'select count(*) from public.' || name, '0');
  end loop;
  perform pg_temp.expect('finder deletes giver’s postings', finder,
    'with d as (delete from public.postings returning 1) select count(*) from d', '0');
  perform pg_temp.expect('finder renames the giver', finder,
    'with d as (update public.profiles set display_name = ''X'' returning 1) select count(*) from d', '0');
  perform pg_temp.expect('finder creates a profile for another', finder,
    format('insert into public.profiles values (%L, ''X'')', other), '42501');
  perform pg_temp.expect('finder edits', finder, format(edit_call, hidden, '{}', '[]'), 'P0002');
  perform pg_temp.expect('a missing posting answers alike', finder, format(edit_call, missing, '{}', '[]'), 'P0002');
  perform pg_temp.expect('finder marks taken', finder, format('select public.mark_item_taken(%L)', item), 'P0002');
  perform pg_temp.expect('finder dismisses', finder,
    format('select public.dismiss_collection_report(%L)', report), 'P0002');

  -- Direct changes that would bypass the functions, also by the owner
  foreach call in array array[
    'update public.postings set pickup_address = ''X''', 'update public.postings set group_photo_path = null',
    'update public.posting_items set title = ''X''', 'update public.posting_items set status = ''available''',
    'delete from public.posting_items', 'delete from public.collection_reports',
    'update public.collection_reports set dismissed_at = now()',
    'delete from public.posting_photo_references', 'select count(*) from public.posting_photo_references',
    'select count(*) from public.ai_analysis_usage', 'update public.ai_analysis_usage set analyses = 1',
    format('insert into public.postings (owner_id, pickup_location) select %L, null', giver),
    format('insert into public.posting_items (posting_id, title) values (%L, ''X'')', hidden),
    format('insert into public.collection_reports (item_id, reporter_id, send_thanks) values (%L, %L, false)', taken, finder),
    'update public.saved_postings set created_at = now()']
  loop
    perform pg_temp.expect('direct: ' || left(call, 60), giver, call, '42501');
  end loop;

  -- Editing
  perform pg_temp.expect('edit with a foreign photo', giver,
    format(edit_call, hidden, json_build_object('group_photo_path', foreign_photo), '[]'), '23503');
  perform pg_temp.expect('edit an item of another posting', giver, format(edit_call, hidden, '{}',
    json_build_array(json_build_object('id', named_item, 'title', 'X', 'description', null))), 'P0002');
  perform pg_temp.expect('add a photo where none was', giver, format(edit_call, named, '{}',
    json_build_array(json_build_object('id', named_item, 'title', 'X', 'description', null, 'photo_path', spare))), '22023');
  perform pg_temp.expect('edit an unknown field', giver, format(edit_call, hidden, '{"owner_id":"x"}', '[]'), '22023');
  perform pg_temp.expect('replace the photo', giver, format(edit_call, hidden, json_build_object(
    'group_photo_path', spare, 'replaced_group_photo_path', photo), '[]'), hidden::text);
  perform pg_temp.expect('a repeated replacement is accepted', giver, format(edit_call, hidden, json_build_object(
    'group_photo_path', spare, 'replaced_group_photo_path', photo), '[]'), hidden::text);
  perform pg_temp.expect('an outdated replacement is refused', giver, format(edit_call, hidden, json_build_object(
    'group_photo_path', spare2, 'replaced_group_photo_path', photo), '[]'), '55000');
  perform pg_temp.expect('giver marks an item taken', giver, format('select public.mark_item_taken(%L)', taken), taken::text);
  perform pg_temp.expect('a second time', giver, format('select public.mark_item_taken(%L)', taken), '55000');
  perform pg_temp.expect('edit a taken item', giver, format(edit_call, hidden, '{}',
    json_build_array(json_build_object('id', taken, 'title', 'X', 'description', null))), '55000');
  perform pg_temp.expect('group photo with a taken item', giver, format(edit_call, hidden, json_build_object(
    'group_photo_path', spare2, 'replaced_group_photo_path', spare), '[]'), '55000');

  -- Storage. Supabase refuses SQL deletes unless this is set; its Storage API does the same.
  perform set_config('storage.allow_delete_query', 'true', true);
  perform pg_temp.expect('giver lists only own photos', giver, 'select count(*) from storage.objects', '3');
  perform pg_temp.expect('upload with another name', giver,
    'insert into storage.objects (bucket_id, name) values (''posting-images'', ''cat.jpg'')', '42501');
  perform pg_temp.expect('move a photo', giver,
    'with d as (update storage.objects set name = ''x'' returning 1) select count(*) from d', '0|42501');
  perform pg_temp.expect('delete another account’s photo', finder, format(
    'with d as (delete from storage.objects where name = %L returning 1) select count(*) from d', spare2), '0');
  perform pg_temp.expect('delete a photo in use', giver,
    format('delete from storage.objects where name = %L', spare), '23503|23001');
  perform pg_temp.expect('delete the replaced photo', giver, format(
    'with d as (delete from storage.objects where name = %L returning 1) select count(*) from d', photo), '1');

  -- Dismissing, withdrawing and the AI limit
  perform pg_temp.expect('giver dismisses, item is listed', giver,
    format('select public.dismiss_collection_report(%L)', report), 'true');
  perform pg_temp.expect('dismissed: gone from the history', finder, 'select count(*) from public.my_collected_items()', '0');
  perform pg_temp.expect('dismissed: no second report', finder,
    format('select report_dismissed from public.report_collection(%L)', item), 'true');
  perform pg_temp.expect('giver marks the saved item taken', giver,
    format('select public.mark_item_taken(%L)', named_item), named_item::text);
  perform pg_temp.expect('saved but unlisted: no details', finder,
    'select string_agg(coalesce(pickup_address, display_name, items::text, latitude::text, ''-''), '','') from public.my_saved_postings()', '-');
  for used in 1..10 loop
    perform pg_temp.expect('AI analysis ' || used, finder, 'select public.consume_ai_analysis()', (10 - used)::text);
  end loop;
  perform pg_temp.expect('AI analysis 11', finder, 'select public.consume_ai_analysis()', '54000');
  perform pg_temp.expect('AI limit is per account', other, 'select public.consume_ai_analysis()', '9');
  perform pg_temp.expect('giver withdraws', giver,
    'with d as (delete from public.postings returning 1) select count(*) from d', '2');
end;
$$;

select ok, check_name, expected, got from results order by ok, n;
rollback;
