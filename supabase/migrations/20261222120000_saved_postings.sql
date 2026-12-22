create table public.saved_postings (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  posting_id uuid not null references public.postings (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, posting_id)
);

-- For the cascade when a posting is withdrawn; the primary key starts with user_id.
create index saved_postings_posting_id_idx on public.saved_postings (posting_id);

alter table public.saved_postings enable row level security;
revoke all on public.saved_postings from public, anon, authenticated;
grant select, insert (posting_id), delete on public.saved_postings to authenticated;

create policy "Users can read their saved postings"
  on public.saved_postings for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Users can save postings"
  on public.saved_postings for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Users can remove their saved postings"
  on public.saved_postings for delete to authenticated
  using ((select auth.uid()) = user_id);


-- Security definer, like nearby_postings, whose listing rule it repeats: a posting without a listed
-- item returns only its id and when it was saved.
create function public.my_saved_postings()
returns table (
  id uuid,
  saved_at timestamptz,
  own boolean,
  latitude double precision,
  longitude double precision,
  pickup_address text,
  created_at timestamptz,
  display_name text,
  group_photo_path text,
  items jsonb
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
    raise exception 'Sign in to see your saved postings' using errcode = 'insufficient_privilege';
  end if;

  return query
  select
    saved.posting_id,
    saved.created_at,
    details.own,
    details.latitude,
    details.longitude,
    details.pickup_address,
    details.created_at,
    details.display_name,
    details.group_photo_path,
    details.items
  from public.saved_postings as saved
  left join lateral (
    select
      p.owner_id = caller_id as own,
      extensions.st_y(p.pickup_location::extensions.geometry) as latitude,
      extensions.st_x(p.pickup_location::extensions.geometry) as longitude,
      p.pickup_address,
      p.created_at,
      profile.display_name,
      p.group_photo_path,
      listed.items
    from public.postings as p
    left join public.profiles as profile
      on p.show_display_name and profile.user_id = p.owner_id
    cross join lateral (
      select jsonb_agg(
        jsonb_build_object(
          'id', i.id,
          'title', i.title,
          'description', i.description,
          'photo_path', i.photo_path
        )
        order by i.sort_order, i.id
      ) as items
      from public.posting_items as i
      where i.posting_id = p.id
        and i.status = 'available'
        and not exists (
          select from public.collection_reports as r
          where r.item_id = i.id and r.dismissed_at is null
        )
    ) as listed
    where p.id = saved.posting_id and listed.items is not null
  ) as details on true
  where saved.user_id = caller_id
  order by saved.created_at desc, saved.posting_id;
end;
$$;

revoke execute on function public.my_saved_postings() from public, anon;
grant execute on function public.my_saved_postings() to authenticated;
