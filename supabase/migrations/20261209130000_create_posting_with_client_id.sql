-- create_posting now takes the new posting's id from the client. A request whose answer was lost
-- can be sent again with the same id, and the posting is still created only once. Replaces the
-- version without an id, so there is one way to create a posting.
drop function public.create_posting(double precision, double precision, text, boolean, text, jsonb);

-- Order matters for retries. Checks of the input alone come first: a repeated request has the same
-- input, so they decide the same way every time. Then the id settles whether an earlier request
-- already created the posting. Only after that come checks of state that can change between
-- requests, the profile and the photos, so they never turn a retry of a created posting into an
-- error.
create function public.create_posting(
  posting_id uuid,
  latitude double precision,
  longitude double precision,
  pickup_address text,
  show_display_name boolean,
  group_photo_path text,
  items jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  item jsonb;
  item_number bigint;
  photo_paths text[];
  object_ids uuid[];
  found_paths bigint;
begin
  if caller_id is null then
    raise exception 'Sign in to publish a posting' using errcode = 'insufficient_privilege';
  end if;

  if create_posting.posting_id is null then
    raise exception 'A posting id is required' using errcode = 'invalid_parameter_value';
  end if;

  -- Rejects NaN and infinity too.
  if latitude is null or longitude is null
    or latitude not between -90 and 90
    or longitude not between -180 and 180
  then
    raise exception 'Invalid pickup coordinates' using errcode = 'invalid_parameter_value';
  end if;

  if show_display_name is null then
    raise exception 'Choose whether to show your name' using errcode = 'invalid_parameter_value';
  end if;

  if jsonb_typeof(items) is distinct from 'array' then
    raise exception 'Items must be a JSON array' using errcode = 'invalid_parameter_value';
  end if;
  if jsonb_array_length(items) not between 1 and 10 then
    raise exception 'A posting has 1 to 10 items' using errcode = 'invalid_parameter_value';
  end if;

  for item, item_number in
    select value, ordinality from jsonb_array_elements(items) with ordinality
  loop
    if jsonb_typeof(item) <> 'object' then
      raise exception 'Item % must be an object', item_number
        using errcode = 'invalid_parameter_value';
    end if;
    -- A missing optional field is the same as null.
    if exists (
        select from jsonb_object_keys(item) as keys (key)
        where key not in ('title', 'description', 'photo_path')
      )
      or jsonb_typeof(item -> 'title') is distinct from 'string'
      or coalesce(jsonb_typeof(item -> 'description'), 'null') not in ('string', 'null')
      or coalesce(jsonb_typeof(item -> 'photo_path'), 'null') not in ('string', 'null')
    then
      raise exception 'Item % has a missing, unknown or mistyped field', item_number
        using errcode = 'invalid_parameter_value';
    end if;
  end loop;

  if create_posting.group_photo_path is not null and exists (
    select from jsonb_array_elements(items) as entry (element)
    where element ->> 'photo_path' is not null
  ) then
    raise exception 'Use either one group photo or item photos, not both'
      using errcode = 'invalid_parameter_value';
  end if;

  photo_paths := array(
    select path
    from (
      select create_posting.group_photo_path as path
      union all
      select element ->> 'photo_path' from jsonb_array_elements(items) as entry (element)
    ) as paths
    where path is not null
  );
  if cardinality(photo_paths) <> (
    select count(distinct path) from unnest(photo_paths) as paths (path)
  ) then
    raise exception 'Each photo can be used only once' using errcode = 'invalid_parameter_value';
  end if;

  -- A request still running with the same id is waited for: if it commits, this inserts nothing;
  -- if it rolls back, this one goes on. Any later error rolls this insert back with the rest.
  insert into public.postings (
    id, owner_id, pickup_location, pickup_address, group_photo_path, show_display_name
  )
  values (
    create_posting.posting_id,
    caller_id,
    extensions.st_setsrid(extensions.st_makepoint(longitude, latitude), 4326)::extensions.geography,
    nullif(regexp_replace(create_posting.pickup_address, '^\s+|\s+$', '', 'g'), ''),
    create_posting.group_photo_path,
    create_posting.show_display_name
  )
  on conflict (id) do nothing;

  if not found then
    -- An earlier request with this id created the posting. Its content isn't compared: the client
    -- sends one id per publishing attempt, always with the same input.
    if exists (
      select from public.postings
      where postings.id = create_posting.posting_id and postings.owner_id = caller_id
    ) then
      return create_posting.posting_id;
    end if;
    raise exception 'This posting id is already used' using errcode = 'unique_violation';
  end if;

  if show_display_name and not exists (
    select from public.profiles where profiles.user_id = caller_id
  ) then
    raise exception 'Add a display name to your profile before showing it'
      using errcode = 'invalid_parameter_value';
  end if;

  -- Only the caller's own uploads in this bucket. Uploads made from the dashboard or with a secret
  -- key have no owner and never match. Both counts must match, so a missing path is never offset by
  -- a second row for another one.
  select coalesce(array_agg(objects.id), '{}'), count(distinct objects.name)
  into object_ids, found_paths
  from storage.objects
  where objects.bucket_id = 'posting-images'
    and objects.name = any (photo_paths)
    and objects.owner_id = caller_id::text;

  if cardinality(object_ids) <> cardinality(photo_paths)
    or found_paths <> cardinality(photo_paths)
  then
    raise exception 'A photo isn''t one of your uploads' using errcode = 'foreign_key_violation';
  end if;

  -- A photo deleted since the check above fails the foreign key; one used by another posting, also
  -- one published concurrently, fails the primary key. Either aborts the whole posting.
  insert into public.posting_photo_references (object_id, posting_id)
  select object_id, create_posting.posting_id from unnest(object_ids) as ids (object_id);

  -- Length and blank checks come from the table constraints.
  insert into public.posting_items (posting_id, title, description, photo_path, sort_order)
  select
    create_posting.posting_id,
    regexp_replace(element ->> 'title', '^\s+|\s+$', '', 'g'),
    nullif(regexp_replace(element ->> 'description', '^\s+|\s+$', '', 'g'), ''),
    element ->> 'photo_path',
    (ordinal - 1)::smallint
  from jsonb_array_elements(items) with ordinality as entry (element, ordinal);

  return create_posting.posting_id;
end;
$$;

revoke execute on function public.create_posting(
  uuid, double precision, double precision, text, boolean, text, jsonb
) from public, anon;
grant execute on function public.create_posting(
  uuid, double precision, double precision, text, boolean, text, jsonb
) to authenticated;
