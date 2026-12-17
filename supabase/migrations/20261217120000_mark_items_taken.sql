alter table public.posting_items
  drop constraint posting_items_status_check,
  add constraint posting_items_status_check check (status in ('available', 'taken'));


create function public.mark_item_taken(item_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
begin
  if caller_id is null then
    raise exception 'Sign in to mark an item as taken' using errcode = 'insufficient_privilege';
  end if;

  -- The expected status is part of the condition, so of concurrent attempts only one changes the
  -- row: the others wait for its lock, then find it taken and change nothing.
  update public.posting_items as items
  set status = 'taken'
  from public.postings
  where items.id = mark_item_taken.item_id
    and postings.id = items.posting_id
    and postings.owner_id = caller_id
    and items.status = 'available';

  if found then
    return mark_item_taken.item_id;
  end if;

  if exists (
    select from public.posting_items as items
    join public.postings on postings.id = items.posting_id
    where items.id = mark_item_taken.item_id and postings.owner_id = caller_id
  ) then
    raise exception 'This item is already taken' using errcode = 'object_not_in_prerequisite_state';
  end if;
  -- The same answer for a missing item and another account's, so nothing about others is revealed.
  raise exception 'No such item in your postings' using errcode = 'no_data_found';
end;
$$;

revoke execute on function public.mark_item_taken(uuid) from public, anon;
grant execute on function public.mark_item_taken(uuid) to authenticated;
