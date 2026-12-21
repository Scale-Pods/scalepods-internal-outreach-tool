-- apply_call_to_sentiment_v2: records a finished call on exactly ONE lead.
--
-- Why this exists
--   The old apply_call_to_sentiment(p_call_id, p_phone, ...) matched leads by the LAST 10 DIGITS of the phone,
--   with no country check, and returned 'ambiguous' (writing NOTHING) when more than one row matched.
--   The n8n sentiment workflow also created a stub lead (campaign_id = NULL, source 'sarvam_call_webhook')
--   whenever its own phone lookup missed, so the real campaign lead + the stub = 2 matches = 'ambiguous'
--   = the call result was never written to the real lead, and the stub showed up as "Unassigned leads".
--
-- What v2 does differently
--   1. p_lead_id (uuid, optional). The outbound call queue already knows the exact lead it dialled.
--      When given, the call is written to THAT lead only (its campaign), nowhere else.
--      Safety check: the dialled number must belong to that lead (full digits equal, or the lead's stored
--      number has no country code and is a suffix of the dialled number). Otherwise nothing is written.
--   2. Without p_lead_id (e.g. inbound calls) it matches on the FULL digit string including the country code
--      (never the last 10 digits). Leads with a campaign are preferred over campaign-less rows.
--      0 matches -> 'not_found', >1 matches -> 'ambiguous'; in both cases nothing is written.
--   3. Slot logic (call_1..3), duplicate-call protection (call_N_ref) and the call_reply_track text are
--      identical to the old function.
--
-- The old function is left untouched, so the workflow can be pointed back at it instantly if needed.
-- Only service_role may execute it (the old function was also denied to anon).
--
-- Run once in the Supabase SQL editor. Safe to re-run.

create or replace function public.apply_call_to_sentiment_v2(
    p_call_id   text,
    p_phone     text,
    p_date      text,
    p_status    text,
    p_sentiment text,
    p_note      text,
    p_recording text,
    p_lead_id   uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
    v_digits          text;
    v_total           integer;
    v_assigned        integer;
    v_ids             uuid[];
    v_lead            public.outreach_leads%rowtype;
    v_slot            integer;
    v_clean_note      text;
    v_call_track_date text;
    v_date_part       text;
    v_reused          boolean := false;
    v_ok              boolean := false;
    v_match_type      text;
begin
    -- 1. Validate inputs
    if nullif(trim(p_call_id), '') is null
       or nullif(trim(p_phone), '') is null then
        return jsonb_build_object('result', 'invalid_input');
    end if;

    -- 2. Validate and format call date
    v_date_part := substring(trim(coalesce(p_date, '')) from '^([0-9]{4}-[0-9]{2}-[0-9]{2})');
    if v_date_part is null then
        return jsonb_build_object('result', 'invalid_date');
    end if;
    v_call_track_date := to_char(v_date_part::date, 'DD Mon YYYY');

    -- 3. FULL digits (country code included). Never truncated to the last 10.
    v_digits := regexp_replace(p_phone, '\D', '', 'g');
    if length(v_digits) < 8 then
        return jsonb_build_object('result', 'invalid_phone');
    end if;

    -- 4. Clean visible note
    v_clean_note := trim(regexp_replace(coalesce(p_note, ''), '\s*\[ref [^]]+\]\s*$', '', 'g'));

    -- 5. Prevent simultaneous updates for the same phone / lead
    perform pg_advisory_xact_lock(hashtextextended(v_digits, 0));
    if p_lead_id is not null then
        perform pg_advisory_xact_lock(hashtextextended(p_lead_id::text, 1));
    end if;

    -- 6. Resolve the ONE lead
    if p_lead_id is not null then
        select * into v_lead
          from public.outreach_leads
         where id = p_lead_id
           for update;

        if not found then
            return jsonb_build_object('result', 'lead_not_found', 'lead_id', p_lead_id);
        end if;

        select exists (
            select 1
              from unnest(array[v_lead.mobile_number, v_lead.mobile_number_2, v_lead.company_phone]) as t(p)
             cross join lateral (select regexp_replace(coalesce(t.p, ''), '\D', '', 'g') as d) x
             where x.d <> ''
               and (
                    x.d = v_digits
                    or (length(x.d) between 8 and 10 and right(v_digits, length(x.d)) = x.d)
               )
        ) into v_ok;

        if not v_ok then
            return jsonb_build_object(
                'result', 'lead_phone_mismatch',
                'lead_id', v_lead.id,
                'phone', v_digits
            );
        end if;

        v_match_type := 'lead_id';
    else
        select count(*), count(*) filter (where l.campaign_id is not null)
          into v_total, v_assigned
          from public.outreach_leads l
         where regexp_replace(coalesce(l.mobile_number,   ''), '\D', '', 'g') = v_digits
            or regexp_replace(coalesce(l.mobile_number_2, ''), '\D', '', 'g') = v_digits
            or regexp_replace(coalesce(l.company_phone,   ''), '\D', '', 'g') = v_digits;

        if v_total = 0 then
            return jsonb_build_object('result', 'not_found', 'phone', v_digits);
        end if;

        select array_agg(l.id)
          into v_ids
          from public.outreach_leads l
         where (
                regexp_replace(coalesce(l.mobile_number,   ''), '\D', '', 'g') = v_digits
             or regexp_replace(coalesce(l.mobile_number_2, ''), '\D', '', 'g') = v_digits
             or regexp_replace(coalesce(l.company_phone,   ''), '\D', '', 'g') = v_digits
         )
           and (v_assigned = 0 or l.campaign_id is not null);

        if cardinality(v_ids) > 1 then
            return jsonb_build_object(
                'result', 'ambiguous',
                'match_type', 'exact_full_digits',
                'phone', v_digits,
                'matching_leads', cardinality(v_ids)
            );
        end if;

        select * into v_lead
          from public.outreach_leads
         where id = v_ids[1]
           for update;

        v_match_type := 'phone_exact';
    end if;

    -- 7. Duplicate call protection using reference columns
    if v_lead.call_1_ref = p_call_id then
        v_slot := 1; v_reused := true;
    elsif v_lead.call_2_ref = p_call_id then
        v_slot := 2; v_reused := true;
    elsif v_lead.call_3_ref = p_call_id then
        v_slot := 3; v_reused := true;

    -- 8. First available call slot
    elsif v_lead.call_1_date is null then
        v_slot := 1;
    elsif v_lead.call_2_date is null then
        v_slot := 2;
    elsif v_lead.call_3_date is null then
        v_slot := 3;
    else
        return jsonb_build_object('result', 'slots_full', 'lead_id', v_lead.id);
    end if;

    -- 9. Write the call slot + call_reply_track (date appended only if not already present)
    if v_slot = 1 then
        update public.outreach_leads
           set call_1_date      = p_date,
               call_1_status    = p_status,
               call_1_sentiment = p_sentiment,
               call_1_note      = v_clean_note,
               call_1_ref       = p_call_id,
               call_recording_1 = p_recording,
               call_reply_track = case
                   when nullif(trim(call_reply_track), '') is null
                       then 'Yes - Call happened on ' || v_call_track_date
                   when position(v_call_track_date in call_reply_track) = 0
                       then call_reply_track || '; ' || v_call_track_date
                   else call_reply_track
               end
         where id = v_lead.id;

    elsif v_slot = 2 then
        update public.outreach_leads
           set call_2_date      = p_date,
               call_2_status    = p_status,
               call_2_sentiment = p_sentiment,
               call_2_note      = v_clean_note,
               call_2_ref       = p_call_id,
               call_recording_2 = p_recording,
               call_reply_track = case
                   when nullif(trim(call_reply_track), '') is null
                       then 'Yes - Call happened on ' || v_call_track_date
                   when position(v_call_track_date in call_reply_track) = 0
                       then call_reply_track || '; ' || v_call_track_date
                   else call_reply_track
               end
         where id = v_lead.id;

    elsif v_slot = 3 then
        update public.outreach_leads
           set call_3_date      = p_date,
               call_3_status    = p_status,
               call_3_sentiment = p_sentiment,
               call_3_note      = v_clean_note,
               call_3_ref       = p_call_id,
               call_recording_3 = p_recording,
               call_reply_track = case
                   when nullif(trim(call_reply_track), '') is null
                       then 'Yes - Call happened on ' || v_call_track_date
                   when position(v_call_track_date in call_reply_track) = 0
                       then call_reply_track || '; ' || v_call_track_date
                   else call_reply_track
               end
         where id = v_lead.id;
    end if;

    -- 10. Result
    return jsonb_build_object(
        'result', case when v_reused then 'already_applied_updated' else 'updated' end,
        'match_type', v_match_type,
        'lead_id', v_lead.id,
        'campaign_id', v_lead.campaign_id,
        'lead_name', v_lead.full_name,
        'phone', v_digits,
        'slot', v_slot,
        'call_id', p_call_id
    );
end;
$function$;

revoke all on function public.apply_call_to_sentiment_v2(text, text, text, text, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.apply_call_to_sentiment_v2(text, text, text, text, text, text, text, uuid) to service_role;
