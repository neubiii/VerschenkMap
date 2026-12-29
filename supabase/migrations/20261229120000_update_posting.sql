-- Fields missing from `details`, and items missing from `changed_items`, stay as they are.
create function public.update_posting(posting_id uuid, details jsonb, changed_items jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  item jsonb;
  item_ids uuid[] := '{}';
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

  if exists (
      select from jsonb_object_keys(details) as keys (key)
      where key not in ('pickup_address', 'show_display_name', 'latitude', 'longitude')
    )
    or jsonb_typeof(details -> 'pickup_address') not in ('string', 'null')
    or jsonb_typeof(details -> 'show_display_name') <> 'boolean'
    or jsonb_typeof(details -> 'latitude') <> 'number'
    or jsonb_typeof(details -> 'longitude') <> 'number'
    or (details ? 'latitude') <> (details ? 'longitude')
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
        where key not in ('id', 'title', 'description')
      )
      or jsonb_typeof(item -> 'id') is distinct from 'string'
      or jsonb_typeof(item -> 'title') is distinct from 'string'
      or coalesce(jsonb_typeof(item -> 'description'), 'missing') not in ('string', 'null')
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
  perform from public.postings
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

  -- After waiting for a concurrent mark_item_taken, the lock returns the new status.
  select count(*), coalesce(bool_or(locked.status <> 'available'), false)
  into found_items, any_taken
  from (
    select posting_items.status
    from public.posting_items
    where posting_items.posting_id = update_posting.posting_id
      and posting_items.id = any (item_ids)
    order by posting_items.id
    for no key update
  ) as locked;

  if found_items <> cardinality(item_ids) then
    raise exception 'A changed item isn''t part of this posting' using errcode = 'no_data_found';
  end if;
  if any_taken then
    raise exception 'A taken item can''t be changed'
      using errcode = 'object_not_in_prerequisite_state';
  end if;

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
      end
    where postings.id = update_posting.posting_id;
  end if;

  update public.posting_items
  set
    title = regexp_replace(element ->> 'title', '^\s+|\s+$', '', 'g'),
    description = nullif(regexp_replace(element ->> 'description', '^\s+|\s+$', '', 'g'), '')
  from jsonb_array_elements(changed_items) as entry (element)
  where posting_items.id = (element ->> 'id')::uuid
    and posting_items.posting_id = update_posting.posting_id;

  return update_posting.posting_id;
end;
$$;

revoke execute on function public.update_posting(uuid, jsonb, jsonb) from public, anon;
grant execute on function public.update_posting(uuid, jsonb, jsonb) to authenticated;
