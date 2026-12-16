-- Speeds up the Campaigns module. Safe to run more than once.
-- Run add_campaigns_performance_indexes.sql first if it has never been applied.

-- Email-active leads (dashboard, Email page).
create index if not exists idx_outreach_leads_email_active
    on public.outreach_leads (id)
    where email_status_1 is not null or email_status_2 is not null or email_reply is not null;

-- WhatsApp-active leads by date (WhatsApp pages, dashboard).
create index if not exists idx_outreach_leads_wa_active
    on public.outreach_leads (last_contacted_at desc, created_at)
    where whatsapp_status is not null;

-- Leads with call attempts (Voice pages).
create index if not exists idx_outreach_leads_called
    on public.outreach_leads (id)
    where call_1_date is not null or call_2_date is not null or call_3_date is not null;

create index if not exists idx_outreach_leads_campaign_alias
    on public.outreach_leads (campaign_id, updated_at desc)
    where assigned_lead is not null;

-- One query instead of ten for the campaign labels.
create or replace function public.get_campaign_alias_map()
returns table (campaign_id text, alias text)
language sql
stable
as $$
    select t.campaign_id::text, mode() within group (order by btrim(t.assigned_lead))
    from public.outreach_leads t
    where t.campaign_id between 1 and 10 and btrim(t.assigned_lead) <> ''
    group by t.campaign_id;
$$;

analyze public.outreach_leads;
