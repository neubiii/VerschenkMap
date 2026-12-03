create extension if not exists postgis with schema extensions;

-- Shown only on postings whose owner chose to show their name.
create table public.profiles (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  display_name text not null
    constraint profiles_display_name_check
    check (display_name ~ '\S' and char_length(display_name) <= 50)
);

-- One donor, one pickup location, one map marker.
create table public.postings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id) on delete cascade,
  pickup_location extensions.geography(point, 4326) not null,
  pickup_address text
    constraint postings_pickup_address_check
    check (pickup_address ~ '\S' and char_length(pickup_address) <= 200),
  group_photo_path text,
  show_display_name boolean not null default false,
  created_at timestamptz not null default now()
);

-- Items share their posting's owner and pickup location.
create table public.posting_items (
  id uuid primary key default gen_random_uuid(),
  posting_id uuid not null references public.postings (id) on delete cascade,
  title text not null
    constraint posting_items_title_check check (title ~ '\S' and char_length(title) <= 80),
  description text
    constraint posting_items_description_check
    check (description ~ '\S' and char_length(description) <= 500),
  photo_path text,
  sort_order smallint not null default 0,
  -- Per item, because items are taken one by one. 'reserved' and 'taken' are added with their
  -- workflows by replacing this constraint.
  status text not null default 'available'
    constraint posting_items_status_check check (status in ('available'))
);

create index postings_owner_id_idx on public.postings (owner_id);
create index postings_pickup_location_idx on public.postings using gist (pickup_location);
create index posting_items_posting_id_idx on public.posting_items (posting_id);

alter table public.profiles enable row level security;
alter table public.postings enable row level security;
alter table public.posting_items enable row level security;

create policy "Users can read their own profile"
  on public.profiles for select to authenticated
  using ((select auth.uid()) = user_id);
create policy "Users can create their own profile"
  on public.profiles for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Users can update their own profile"
  on public.profiles for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Users can delete their own profile"
  on public.profiles for delete to authenticated
  using ((select auth.uid()) = user_id);

create policy "Owners can read their postings"
  on public.postings for select to authenticated
  using ((select auth.uid()) = owner_id);
create policy "Owners can update their postings"
  on public.postings for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);
create policy "Owners can delete their postings"
  on public.postings for delete to authenticated
  using ((select auth.uid()) = owner_id);

create policy "Owners can read their postings' items"
  on public.posting_items for select to authenticated
  using (exists (
    select 1 from public.postings
    where postings.id = posting_items.posting_id and postings.owner_id = (select auth.uid())
  ));
create policy "Owners can update their postings' items"
  on public.posting_items for update to authenticated
  using (exists (
    select 1 from public.postings
    where postings.id = posting_items.posting_id and postings.owner_id = (select auth.uid())
  ));

-- Replaces Supabase's default grant of every privilege; anon gets none. Owners may change only
-- columns their table constraints fully validate. Postings and items can't be inserted directly:
-- the future create function will insert a posting with all its items in one transaction, checking
-- coordinates and photo references. Owners withdraw a whole posting rather than delete single
-- items, so a posting never loses its last item.
revoke all on public.profiles, public.postings, public.posting_items from anon, authenticated;

grant select on public.profiles, public.postings, public.posting_items to authenticated;
grant insert (user_id, display_name), update (display_name), delete
  on public.profiles to authenticated;
grant update (pickup_address, show_display_name), delete on public.postings to authenticated;
grant update (title, description, sort_order) on public.posting_items to authenticated;

-- Security definer, because the owner-only tables must be readable for everyone here. The returned
-- columns are therefore the privacy boundary: no owner id, and a display name only where chosen.
create function public.nearby_postings(
  center_lat double precision,
  center_lng double precision,
  radius_m integer
)
returns table (
  id uuid,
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
strict
security definer
set search_path = ''
as $$
begin
  if center_lat not between -90 and 90
    or center_lng not between -180 and 180
    or radius_m not between 1 and 5000
  then
    raise exception 'Invalid centre or radius (1 to 5000 meters)'
      using errcode = 'invalid_parameter_value';
  end if;

  return query
  select
    p.id,
    extensions.st_y(p.pickup_location::extensions.geometry),
    extensions.st_x(p.pickup_location::extensions.geometry),
    p.pickup_address,
    p.created_at,
    profile.display_name,
    p.group_photo_path,
    available.items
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
    where i.posting_id = p.id and i.status = 'available'
  ) as available
  where available.items is not null
    and extensions.st_dwithin(
      p.pickup_location,
      extensions.st_setsrid(extensions.st_makepoint(center_lng, center_lat), 4326)::extensions.geography,
      radius_m
    )
  order by p.created_at desc
  limit 200;
end;
$$;

revoke execute on function public.nearby_postings(double precision, double precision, integer)
  from public;
grant execute on function public.nearby_postings(double precision, double precision, integer)
  to anon, authenticated;
