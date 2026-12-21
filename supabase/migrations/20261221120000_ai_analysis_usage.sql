create table public.ai_analysis_usage (
  user_id uuid primary key references auth.users (id) on delete cascade,
  usage_date date not null,
  analyses integer not null
    constraint ai_analysis_usage_analyses_check check (analyses between 1 and 10)
);

alter table public.ai_analysis_usage enable row level security;
revoke all on public.ai_analysis_usage from public, anon, authenticated;


create function public.consume_ai_analysis()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  caller_id uuid := auth.uid();
  today date := (now() at time zone 'utc')::date;
  used integer;
begin
  if caller_id is null then
    raise exception 'Sign in to analyse photos' using errcode = 'insufficient_privilege';
  end if;

  insert into public.ai_analysis_usage as stored (user_id, usage_date, analyses)
  values (caller_id, today, 1)
  on conflict (user_id) do update
  set usage_date = greatest(stored.usage_date, excluded.usage_date),
      analyses = case
        when stored.usage_date >= excluded.usage_date then stored.analyses + 1
        else 1
      end
  where stored.usage_date < excluded.usage_date or stored.analyses < 10
  returning stored.analyses into used;

  if not found then
    raise exception 'At most 10 AI analyses per day' using errcode = 'program_limit_exceeded';
  end if;

  return 10 - used;
end;
$$;

revoke execute on function public.consume_ai_analysis() from public, anon;
grant execute on function public.consume_ai_analysis() to authenticated;
