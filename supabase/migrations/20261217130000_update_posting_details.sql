revoke update (pickup_address, show_display_name) on public.postings from authenticated;
drop policy "Owners can update their postings" on public.postings;


create function public.update_posting_details(
  posting_id uuid,
  pickup_address text,
  show_display_name boolean,
  latitude double precision,
  longitude double precision
)
returns table (saved_pickup_address text, saved_show_display_name boolean)
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
begin
  if caller_id is null then
    raise exception 'Sign in to change a posting' using errcode = 'insufficient_privilege';
  end if;

  if update_posting_details.show_display_name is null then
    raise exception 'Choose whether to show your name' using errcode = 'invalid_parameter_value';
  end if;

  -- Both coordinates or neither. Rejects NaN and infinity too.
  if (update_posting_details.latitude is null) <> (update_posting_details.longitude is null)
    or update_posting_details.latitude not between -90 and 90
    or update_posting_details.longitude not between -180 and 180
  then
    raise exception 'Invalid pickup coordinates' using errcode = 'invalid_parameter_value';
  end if;

  if update_posting_details.show_display_name and not exists (
    select from public.profiles where profiles.user_id = caller_id
  ) then
    raise exception 'Add a display name to your profile before showing it'
      using errcode = 'invalid_parameter_value';
  end if;

  -- One statement, so the address, the name choice and the location change together or not at
  -- all. Length and blank checks come from the table constraints.
  return query
  with updated as (
    update public.postings
    set
      pickup_address = nullif(
        regexp_replace(update_posting_details.pickup_address, '^\s+|\s+$', '', 'g'), ''
      ),
      show_display_name = update_posting_details.show_display_name,
      pickup_location = case
        when update_posting_details.latitude is null then postings.pickup_location
        else extensions.st_setsrid(
          extensions.st_makepoint(update_posting_details.longitude, update_posting_details.latitude),
          4326
        )::extensions.geography
      end
    where postings.id = update_posting_details.posting_id and postings.owner_id = caller_id
    returning postings.pickup_address, postings.show_display_name
  )
  select updated.pickup_address, updated.show_display_name from updated;

  if not found then
    raise exception 'No such posting among yours' using errcode = 'no_data_found';
  end if;
end;
$$;

revoke execute on function public.update_posting_details(
  uuid, text, boolean, double precision, double precision
) from public, anon;
grant execute on function public.update_posting_details(
  uuid, text, boolean, double precision, double precision
) to authenticated;
