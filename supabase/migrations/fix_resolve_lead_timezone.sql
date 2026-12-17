-- Fixes resolve_lead_timezone(), used by the n8n workflow
-- "Sarvam Call Sentiment FINAL (Claude + Storage + Lead Timezone)".
--
-- Old version failed on every call with: column l.name does not exist
-- (outreach_leads has full_name, not name), so call times silently fell back to UTC.
--
-- New behaviour, always returns exactly ONE row { timezone }:
--   1. outreach_leads.timezone of the lead matched by phone (last 10 digits,
--      uses the existing trigram indexes on mobile_number / mobile_number_2)
--   2. otherwise a timezone derived from the dial code
--   3. otherwise 'UTC'
-- Any value that is not a real IANA zone is ignored, so n8n never gets a bad zone.
--
-- Run once in the Supabase SQL editor. Safe to re-run.

drop function if exists public.resolve_lead_timezone(text);

create function public.resolve_lead_timezone(p_phone text)
returns table (timezone text)
language plpgsql
stable
set search_path = public, pg_catalog
as $$
declare
  v_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_last10 text := right(regexp_replace(coalesce(p_phone, ''), '\D', '', 'g'), 10);
  v_tz     text;
begin
  -- 1) the lead's own stored timezone
  if length(v_last10) = 10 then
    select l.timezone
      into v_tz
      from public.outreach_leads l
     where l.timezone is not null
       and btrim(l.timezone) <> ''
       and (l.mobile_number ilike '%' || v_last10 || '%'
            or l.mobile_number_2 ilike '%' || v_last10 || '%')
       and exists (select 1 from pg_timezone_names z where z.name = btrim(l.timezone))
     order by l.updated_at desc
     limit 1;
  end if;

  -- 2) derive from the dial code
  if v_tz is null then
    v_tz := case
      when v_digits like '971%'                          then 'Asia/Dubai'
      when v_digits like '966%'                          then 'Asia/Riyadh'
      when v_digits like '974%'                          then 'Asia/Qatar'
      when v_digits like '44%'                           then 'Europe/London'
      when v_digits like '61%'                           then 'Australia/Sydney'
      when v_digits like '65%'                           then 'Asia/Singapore'
      when v_digits like '92%'                           then 'Asia/Karachi'
      when v_digits like '91%' and length(v_digits) = 12 then 'Asia/Kolkata'
      when v_digits like '1%'  and length(v_digits) = 11 then 'America/New_York'
      else null
    end;
  end if;

  -- 3) last resort
  return query select coalesce(btrim(v_tz), 'UTC');
end;
$$;

grant execute on function public.resolve_lead_timezone(text) to anon, authenticated, service_role;
