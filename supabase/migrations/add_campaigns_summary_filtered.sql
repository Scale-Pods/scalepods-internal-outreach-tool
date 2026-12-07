-- Date-scoped per-campaign breakdown for the Campaigns dashboard.
--
-- get_campaigns_summary() aggregates the ENTIRE outreach_leads table on every
-- dashboard load. This variant restricts the aggregate to leads that had any
-- activity (created / contacted / replied) inside [p_from, p_to], matching the
-- semantics of get_campaigns_dashboard_stats_filtered(), so the default
-- "last 7 days" view only touches recent rows (index-assisted).
--
-- Idempotent; safe to run in the Supabase SQL editor.
create or replace function public.get_campaigns_summary_filtered(p_from timestamptz, p_to timestamptz)
returns table (
    campaign_id text,
    campaign_name text,
    total_leads integer,
    email_sent integer,
    email_replied integer,
    unsubscribed integer,
    bounced integer,
    whatsapp_active integer,
    voice_active integer,
    contacted integer,
    new_leads integer
)
language sql
stable
as $$
    select
        coalesce(t.campaign_id::text, 'unknown') as campaign_id,
        coalesce(
            max(t.email_status_1 ->> 'campaign_name') filter (where t.email_status_1 ->> 'campaign_name' is not null),
            max((t.email_reply -> 0) ->> 'campaign_name') filter (where t.email_reply is not null and jsonb_typeof(t.email_reply) = 'array' and jsonb_array_length(t.email_reply) > 0),
            initcap(replace(max(t.campaign_key), '_', ' ')),
            'Campaign ' || coalesce(t.campaign_id::text, 'unknown')
        ) as campaign_name,
        count(*)::integer as total_leads,
        count(*) filter (where public._outreach_email_sent_count(t) > 0)::integer as email_sent,
        count(*) filter (where public._outreach_has_email_reply(t))::integer as email_replied,
        count(*) filter (where t.unsubscribed)::integer as unsubscribed,
        count(*) filter (where t.bounced)::integer as bounced,
        count(*) filter (where t.whatsapp_status is not null and t.whatsapp_status <> '')::integer as whatsapp_active,
        count(*) filter (where t.voice_status is not null and t.voice_status <> '')::integer as voice_active,
        count(*) filter (where t.lead_status = 'contacted')::integer as contacted,
        count(*) filter (where t.lead_status = 'new')::integer as new_leads
    from public.outreach_leads t
    where (t.created_at between p_from and p_to)
       or (t.last_contacted_at between p_from and p_to)
       or (t.last_replied_at between p_from and p_to)
    group by coalesce(t.campaign_id::text, 'unknown')
    order by count(*) desc;
$$;

-- Supports the created_at arm of the filter above.
create index if not exists idx_outreach_leads_created_at
    on public.outreach_leads (created_at desc);
