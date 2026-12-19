create table public.collection_reports (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.posting_items (id) on delete cascade,
  reporter_id uuid not null references auth.users (id) on delete cascade,
  send_thanks boolean not null,
  created_at timestamptz not null default now(),
  -- Dismissed reports are kept, so their reporter can't report the same item again.
  dismissed_at timestamptz,
  constraint collection_reports_one_per_reporter unique (item_id, reporter_id)
);

-- At most one active report per item. Also serves nearby_postings' check for active reports.
create unique index collection_reports_one_active_idx
  on public.collection_reports (item_id) where dismissed_at is null;

-- For the rate limit's count, and the cascade when an account is deleted.
create index collection_reports_reporter_id_created_at_idx
  on public.collection_reports (reporter_id, created_at);

alter table public.collection_reports enable row level security;
revoke all on public.collection_reports from anon, authenticated;
grant select (id, item_id, send_thanks, created_at, dismissed_at)
  on public.collection_reports to authenticated;

create policy "Owners can read reports on their items"
  on public.collection_reports for select to authenticated
  using (exists (
    select 1 from public.posting_items
    join public.postings on postings.id = posting_items.posting_id
    where posting_items.id = collection_reports.item_id
      and postings.owner_id = (select auth.uid())
  ));


create function public.report_collection(item_id uuid, send_thanks boolean default false)
returns table (
  report_id uuid,
  saved_send_thanks boolean,
  report_dismissed boolean,
  item_listed boolean
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  item_owner_id uuid;
  item_status text;
  recent_reports bigint;
  reported_at timestamptz;
begin
  if caller_id is null then
    raise exception 'Sign in to report a collected item' using errcode = 'insufficient_privilege';
  end if;

  if report_collection.item_id is null or report_collection.send_thanks is null then
    raise exception 'An item and a thanks choice are required'
      using errcode = 'invalid_parameter_value';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('collection_reports:' || caller_id::text, 0));

  return query
  select
    reports.id,
    reports.send_thanks,
    reports.dismissed_at is not null,
    items.status = 'available' and not exists (
      select from public.collection_reports as active
      where active.item_id = items.id and active.dismissed_at is null
    )
  from public.collection_reports as reports
  join public.posting_items as items on items.id = reports.item_id
  where reports.item_id = report_collection.item_id and reports.reporter_id = caller_id;

  if found then
    return;
  end if;

  select postings.owner_id, items.status
  into item_owner_id, item_status
  from public.posting_items as items
  join public.postings on postings.id = items.posting_id
  where items.id = report_collection.item_id
  for update of items;

  -- A missing item and one whose posting was withdrawn alike.
  if not found then
    raise exception 'No such item' using errcode = 'no_data_found';
  end if;

  if item_owner_id = caller_id then
    raise exception 'You can''t report your own item' using errcode = 'check_violation';
  end if;
 
  if item_status <> 'available' or exists (
    select from public.collection_reports as active
    where active.item_id = report_collection.item_id and active.dismissed_at is null
  ) then
    raise exception 'This item is no longer listed'
      using errcode = 'object_not_in_prerequisite_state';
  end if;

  -- The time after both locks rather than now(), the transaction's start: a request that waited
  -- would otherwise store a time before reports committed ahead of it, and leave the window too
  -- early. The count and the insert use the same time.
  reported_at := clock_timestamp();

  -- Dismissed reports count too, so dismissing doesn't refill an abuser's allowance.
  select count(*)
  into recent_reports
  from public.collection_reports as reports
  where reports.reporter_id = caller_id and reports.created_at > reported_at - interval '24 hours';

  if recent_reports >= 10 then
    raise exception 'At most 10 collection reports in 24 hours'
      using errcode = 'program_limit_exceeded';
  end if;

  return query
  with inserted as (
    insert into public.collection_reports (item_id, reporter_id, send_thanks, created_at)
    values (report_collection.item_id, caller_id, report_collection.send_thanks, reported_at)
    returning collection_reports.id, collection_reports.send_thanks
  )
  select inserted.id, inserted.send_thanks, false, false from inserted;
end;
$$;

revoke execute on function public.report_collection(uuid, boolean) from public, anon;
grant execute on function public.report_collection(uuid, boolean) to authenticated;


-- Dismisses one report on the caller's item, which lists the item again unless it is taken.
-- Answers whether the item is listed now; a retry of a dismissal succeeds the same way.
create function public.dismiss_collection_report(report_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  listed boolean;
begin
  if caller_id is null then
    raise exception 'Sign in to dismiss a report' using errcode = 'insufficient_privilege';
  end if;

  if dismiss_collection_report.report_id is null then
    raise exception 'A report is required' using errcode = 'invalid_parameter_value';
  end if;

  -- The expected state is part of the condition, as in mark_item_taken: of concurrent dismissals
  -- one changes the row, the others then find it dismissed and change nothing.
  update public.collection_reports as reports
  set dismissed_at = now()
  from public.posting_items as items
  join public.postings on postings.id = items.posting_id
  where reports.id = dismiss_collection_report.report_id
    and items.id = reports.item_id
    and postings.owner_id = caller_id
    and reports.dismissed_at is null;

  select
    items.status = 'available' and not exists (
      select from public.collection_reports as active
      where active.item_id = items.id and active.dismissed_at is null
    )
  into listed
  from public.collection_reports as reports
  join public.posting_items as items on items.id = reports.item_id
  join public.postings on postings.id = items.posting_id
  where reports.id = dismiss_collection_report.report_id and postings.owner_id = caller_id;

  -- The same answer for a missing report and one on another account's item.
  if not found then
    raise exception 'No such report on your items' using errcode = 'no_data_found';
  end if;

  return listed;
end;
$$;

revoke execute on function public.dismiss_collection_report(uuid) from public, anon;
grant execute on function public.dismiss_collection_report(uuid) to authenticated;


-- Unchanged except that items with an active collection report are left out. Replacing the function
-- keeps its grants.
create or replace function public.nearby_postings(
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
    where i.posting_id = p.id
      and i.status = 'available'
      and not exists (
        select from public.collection_reports as r
        where r.item_id = i.id and r.dismissed_at is null
      )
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
