-- Unchanged except for replaced_group_photo_path and replaced_photo_path: a delayed request that
-- names them can't overwrite a photo saved after it.
create or replace function public.update_posting(posting_id uuid, details jsonb, changed_items jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  item jsonb;
  item_ids uuid[] := '{}';
  stored_group_photo text;
  replaces_group_photo boolean;
  new_paths text[];
  replaced_paths text[];
  old_paths text[];
  object_ids uuid[];
  found_items bigint;
  any_taken boolean;
begin
  if caller_id is null then
    raise exception 'Sign in to change a posting' using errcode = 'insufficient_privilege';
  end if;

  if update_posting.posting_id is null
    or jsonb_typeof(details) is distinct from 'object'
    or jsonb_typeof(changed_items) is distinct from 'array'
  then
    raise exception 'A posting id, details and changed items are required'
      using errcode = 'invalid_parameter_value';
  end if;

  if jsonb_array_length(changed_items) > 10 then
    raise exception 'At most 10 items can be changed at once'
      using errcode = 'invalid_parameter_value';
  end if;

  if exists (
      select from jsonb_object_keys(details) as keys (key)
      where key not in (
        'pickup_address', 'show_display_name', 'latitude', 'longitude', 'group_photo_path',
        'replaced_group_photo_path'
      )
    )
    or jsonb_typeof(details -> 'pickup_address') not in ('string', 'null')
    or jsonb_typeof(details -> 'show_display_name') <> 'boolean'
    or jsonb_typeof(details -> 'latitude') <> 'number'
    or jsonb_typeof(details -> 'longitude') <> 'number'
    or (details ? 'latitude') <> (details ? 'longitude')
    or jsonb_typeof(details -> 'group_photo_path') <> 'string'
    or jsonb_typeof(details -> 'replaced_group_photo_path') <> 'string'
  then
    raise exception 'The details have an unknown, mistyped or incomplete field'
      using errcode = 'invalid_parameter_value';
  end if;

  if (details ->> 'latitude')::numeric not between -90 and 90
    or (details ->> 'longitude')::numeric not between -180 and 180
  then
    raise exception 'Invalid pickup coordinates' using errcode = 'invalid_parameter_value';
  end if;

  for item in select value from jsonb_array_elements(changed_items)
  loop
    if jsonb_typeof(item) <> 'object' then
      raise exception 'Each changed item must be an object'
        using errcode = 'invalid_parameter_value';
    end if;
    if exists (
        select from jsonb_object_keys(item) as keys (key)
        where key not in ('id', 'title', 'description', 'photo_path', 'replaced_photo_path')
      )
      or jsonb_typeof(item -> 'id') is distinct from 'string'
      or jsonb_typeof(item -> 'title') is distinct from 'string'
      or coalesce(jsonb_typeof(item -> 'description'), 'missing') not in ('string', 'null')
      or jsonb_typeof(item -> 'photo_path') <> 'string'
      or jsonb_typeof(item -> 'replaced_photo_path') <> 'string'
    then
      raise exception 'A changed item has a missing, unknown or mistyped field'
        using errcode = 'invalid_parameter_value';
    end if;
    if (item ->> 'id')::uuid = any (item_ids) then
      raise exception 'Each item can be changed only once'
        using errcode = 'invalid_parameter_value';
    end if;
    item_ids := item_ids || (item ->> 'id')::uuid;
  end loop;

  -- Locked until the end, and before the items, as a withdrawal does.
  select postings.group_photo_path into stored_group_photo
  from public.postings
  where postings.id = update_posting.posting_id and postings.owner_id = caller_id
  for no key update;
  if not found then
    raise exception 'No such posting among yours' using errcode = 'no_data_found';
  end if;

  if (details ->> 'show_display_name')::boolean and not exists (
    select from public.profiles where profiles.user_id = caller_id
  ) then
    raise exception 'Add a display name to your profile before showing it'
      using errcode = 'invalid_parameter_value';
  end if;

  -- A path the posting already uses there is a repeated request, not a replacement.
  replaces_group_photo := details ? 'group_photo_path'
    and details ->> 'group_photo_path' is distinct from stored_group_photo;

  -- After waiting for a concurrent mark_item_taken, the lock returns the new status. A group photo
  -- shows every item, so replacing it locks and checks them all.
  select
    count(*) filter (where locked.id = any (item_ids)),
    coalesce(bool_or(locked.status <> 'available'), false)
  into found_items, any_taken
  from (
    select posting_items.id, posting_items.status
    from public.posting_items
    where posting_items.posting_id = update_posting.posting_id
      and (replaces_group_photo or posting_items.id = any (item_ids))
    order by posting_items.id
    for no key update
  ) as locked;

  if found_items <> cardinality(item_ids) then
    raise exception 'A changed item isn''t part of this posting' using errcode = 'no_data_found';
  end if;
  if any_taken then
    raise exception 'A taken item and its group photo can''t be changed'
      using errcode = 'object_not_in_prerequisite_state';
  end if;

  select
    coalesce(array_agg(new_path), '{}'),
    coalesce(array_agg(old_path), '{}'),
    coalesce(array_agg(coalesce(replaced_path, old_path)), '{}')
  into new_paths, old_paths, replaced_paths
  from (
    select
      details ->> 'group_photo_path', stored_group_photo, details ->> 'replaced_group_photo_path'
    union all
    select element ->> 'photo_path', posting_items.photo_path, element ->> 'replaced_photo_path'
    from jsonb_array_elements(changed_items) as entry (element)
    join public.posting_items on posting_items.id = (element ->> 'id')::uuid
  ) as photos (new_path, old_path, replaced_path)
  where new_path is not null and new_path is distinct from old_path;

  if array_position(old_paths, null) is not null then
    raise exception 'Only an existing photo can be replaced'
      using errcode = 'invalid_parameter_value';
  end if;
  if replaced_paths <> old_paths then
    raise exception 'A photo was replaced meanwhile'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
  if cardinality(new_paths) <> (
    select count(distinct path) from unnest(new_paths) as paths (path)
  ) then
    raise exception 'Each photo can be used only once' using errcode = 'invalid_parameter_value';
  end if;

  object_ids := array(
    select objects.id
    from storage.objects
    where objects.bucket_id = 'posting-images'
      and objects.name = any (new_paths)
      and objects.owner_id = caller_id::text
  );
  if cardinality(object_ids) <> cardinality(new_paths) then
    raise exception 'A photo isn''t one of your uploads' using errcode = 'foreign_key_violation';
  end if;

  -- Added before the old ones go, so a photo that any posting uses, this one included, is refused.
  insert into public.posting_photo_references (object_id, posting_id)
  select object_id, update_posting.posting_id from unnest(object_ids) as ids (object_id);

  delete from public.posting_photo_references as photo_references
  using storage.objects
  where photo_references.posting_id = update_posting.posting_id
    and photo_references.object_id = objects.id
    and objects.bucket_id = 'posting-images'
    and objects.name = any (old_paths);

  -- Length and blank checks come from the table constraints.
  if details <> '{}' then
    update public.postings
    set
      pickup_address = case
        when details ? 'pickup_address' then
          nullif(regexp_replace(details ->> 'pickup_address', '^\s+|\s+$', '', 'g'), '')
        else postings.pickup_address
      end,
      show_display_name = coalesce(
        (details ->> 'show_display_name')::boolean, postings.show_display_name
      ),
      pickup_location = case
        when details ? 'latitude' then
          extensions.st_setsrid(
            extensions.st_makepoint(
              (details ->> 'longitude')::double precision,
              (details ->> 'latitude')::double precision
            ),
            4326
          )::extensions.geography
        else postings.pickup_location
      end,
      group_photo_path = coalesce(details ->> 'group_photo_path', postings.group_photo_path)
    where postings.id = update_posting.posting_id;
  end if;

  update public.posting_items
  set
    title = regexp_replace(element ->> 'title', '^\s+|\s+$', '', 'g'),
    description = nullif(regexp_replace(element ->> 'description', '^\s+|\s+$', '', 'g'), ''),
    photo_path = coalesce(element ->> 'photo_path', posting_items.photo_path)
  from jsonb_array_elements(changed_items) as entry (element)
  where posting_items.id = (element ->> 'id')::uuid
    and posting_items.posting_id = update_posting.posting_id;

  return update_posting.posting_id;
end;
$$;
