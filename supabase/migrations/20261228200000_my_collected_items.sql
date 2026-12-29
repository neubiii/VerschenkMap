create function public.my_collected_items()
returns table (
  item_id uuid,
  title text,
  description text,
  photo_path text,
  display_name text,
  reported_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
begin
  if caller_id is null then
    raise exception 'Sign in to see your collected items' using errcode = 'insufficient_privilege';
  end if;

  return query
  select i.id, i.title, i.description, i.photo_path, profile.display_name, r.created_at
  from public.collection_reports as r
  join public.posting_items as i on i.id = r.item_id
  join public.postings as p on p.id = i.posting_id
  left join public.profiles as profile
    on p.show_display_name and profile.user_id = p.owner_id
  where r.reporter_id = caller_id and r.dismissed_at is null
  order by r.created_at desc, r.id;
end;
$$;

revoke execute on function public.my_collected_items() from public, anon;
grant execute on function public.my_collected_items() to authenticated;
