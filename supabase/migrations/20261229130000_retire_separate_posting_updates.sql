-- Move to supabase/migrations/ only once the frontend that saves through update_posting is live.
drop policy "Owners can update their postings' items" on public.posting_items;
revoke update (title, description, sort_order) on public.posting_items from authenticated;

drop function public.update_posting_details(
  uuid, text, boolean, double precision, double precision
);
