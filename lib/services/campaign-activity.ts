import { supabaseAdmin } from '@/lib/supabase';
import { swrCache } from '@/lib/swr-cache';
import {
    campaignColor,
    getCampaignAliasMap,
    getInstantlyCampaignStatusMap,
    resolveCampaignAliasFromMap,
    resolveInstantlyStatusFromMap,
    type CampaignSummary,
} from '@/lib/services/campaigns';
import {
    getCampaignWaOverview,
    normalizeCampaignWaLead,
    parseJsonbArray,
    parseSafeTimestamp,
    resolveCampaignInfo,
    type CampaignWaOverviewStats,
} from '@/lib/services/campaign-whatsapp';
import { getCampaignVoiceOverview, type CampaignVoiceOverviewStats } from '@/lib/services/campaign-voice';

// Date-scoped campaign figures across email, WhatsApp and voice.
//
// Everything is counted from the timestamp of the actual message, reply or call.
// outreach_leads.last_replied_at is deliberately NOT used: a backfill stamps old
// replies with the time it ran, which made them look like new ones.

export interface CampaignActivity {
    campaigns: CampaignSummary[];
    whatsapp: CampaignWaOverviewStats;
    voice: CampaignVoiceOverviewStats;
}

const UNASSIGNED = 'unknown';
const PAGE = 1000;

const ACTIVITY_COLUMNS = `
    id, campaign_id, campaign_key, outreach_channels, lead_status, whatsapp_status,
    whatsapp_outreach_message, whatsapp_conversation, unsubscribed, bounced,
    last_contacted_at, created_at, email_reply,
    email_status_1, email_status_2, email_status_3, email_status_4, email_status_5,
    email_status_6, email_status_7, email_status_8, email_status_9, email_status_10
`;

/** Every lead that could have had activity since `fromIso`.
 *  Run as two queries: one combined OR hit Postgres' statement timeout. */
async function fetchCandidateLeads(fromIso: string, toIso: string): Promise<any[]> {
    const fetchWhere = async (condition: string) => {
        const rows: any[] = [];
        for (let offset = 0; ; offset += PAGE) {
            const { data, error } = await supabaseAdmin
                .from('outreach_leads')
                .select(ACTIVITY_COLUMNS)
                .or(condition)
                .order('id', { ascending: true })
                .range(offset, offset + PAGE - 1);
            if (error) throw new Error(error.message);
            rows.push(...(data || []));
            if (!data || data.length < PAGE) return rows;
        }
    };

    const [recent, emailed] = await Promise.all([
        fetchWhere(`and(created_at.gte.${fromIso},created_at.lte.${toIso}),last_contacted_at.gte.${fromIso}`),
        fetchWhere('email_status_1.not.is.null,email_status_2.not.is.null,email_reply.not.is.null'),
    ]);
    return Array.from(new Map([...recent, ...emailed].map(r => [r.id, r])).values());
}

/** Status code per campaign for WhatsApp campaigns: '1' active, '2' paused. */
async function getWhatsAppCampaignStatusMap(): Promise<Record<string, string>> {
    const { data, error } = await supabaseAdmin
        .from('outreach_whatsapp_campaign_config')
        .select('campaign_id, enabled');
    if (error) {
        console.error('[campaign-activity] WhatsApp campaign config lookup failed:', error.message);
        return {};
    }
    return Object.fromEntries((data || []).map(r => [String(r.campaign_id), r.enabled ? '1' : '2']));
}

interface Tally {
    totalLeads: number;
    contacted: number;
    newLeads: number;
    replied: number;
    emailSent: number;
    emailReplied: number;
    unsubscribed: number;
    bounced: number;
    whatsappActive: number;
    whatsappFailed: number;
    voiceActive: number;
}

const emptyTally = (): Tally => ({
    totalLeads: 0, contacted: 0, newLeads: 0, replied: 0, emailSent: 0, emailReplied: 0,
    unsubscribed: 0, bounced: 0, whatsappActive: 0, whatsappFailed: 0, voiceActive: 0,
});

async function computeActivity(fromIso: string, toIso: string): Promise<CampaignActivity> {
    const range = { from: fromIso, to: toIso };
    const [rows, whatsapp, voice, aliasMap, instantlyMap, waStatusMap] = await Promise.all([
        fetchCandidateLeads(fromIso, toIso),
        getCampaignWaOverview(range),
        getCampaignVoiceOverview(range),
        getCampaignAliasMap(),
        getInstantlyCampaignStatusMap(),
        getWhatsAppCampaignStatusMap(),
    ]);

    const fromMs = parseSafeTimestamp(fromIso);
    const toMs = parseSafeTimestamp(toIso);
    const inRange = (raw: unknown) => {
        if (!raw) return false;
        const t = parseSafeTimestamp(raw);
        return t >= fromMs && t <= toMs;
    };

    const tallies = new Map<string, Tally>();
    const tallyFor = (key: string) => {
        let t = tallies.get(key);
        if (!t) tallies.set(key, (t = emptyTally()));
        return t;
    };

    // Which channel a campaign runs on is taken from every candidate lead, not
    // just the ones active in the range, so its status doesn't change with the
    // date filter. (Candidates include every lead with email history.)
    const emailCampaigns = new Set<string>();
    const whatsappCampaigns = new Set<string>();

    for (const row of rows) {
        const wa = normalizeCampaignWaLead(row, { fromIso, toIso });
        const channels: string[] = Array.isArray(row.outreach_channels) ? row.outreach_channels : [];
        const key = String(wa.campaignId ?? UNASSIGNED);
        if (channels.includes('email')) emailCampaigns.add(key);
        if (channels.includes('whatsapp')) whatsappCampaigns.add(key);

        let emailSent = false;
        for (let i = 1; i <= 10; i++) {
            const step = row[`email_status_${i}`];
            if (step?.status && inRange(step.sent_at)) { emailSent = true; break; }
        }
        const emailReplied = parseJsonbArray<any>(row.email_reply).some(r => inRange(r?.received_at));
        const waSent = wa.messagesSentCount > 0;
        const replied = emailReplied || wa.repliesCount > 0;
        const contactedInRange = inRange(row.last_contacted_at);

        const active = emailSent || replied || waSent || contactedInRange || inRange(row.created_at);
        if (!active) continue;

        const voiceOnly = channels.includes('voice') && !channels.includes('email') && !channels.includes('whatsapp');
        const contacted = emailSent || waSent || (voiceOnly && contactedInRange);

        const t = tallyFor(key);
        t.totalLeads++;
        if (contacted) t.contacted++;
        else if (row.lead_status === 'new') t.newLeads++;
        if (replied) t.replied++;
        if (emailSent) t.emailSent++;
        if (emailReplied) t.emailReplied++;
        if (row.unsubscribed) t.unsubscribed++;
        if (row.bounced) t.bounced++;
        if (waSent) t.whatsappActive++;
        if (wa.isFailed && contactedInRange) t.whatsappFailed++;
        if (channels.includes('voice') && contactedInRange) t.voiceActive++;
    }

    // Breakdown keys can be a campaign_key when no campaign number is known.
    const toKey = (id: string) => (/^\d+$/.test(id) ? id : UNASSIGNED);
    const waByCampaign = new Map<string, { sent: number; replies: number }>();
    for (const c of whatsapp.campaignBreakdown) {
        const entry = waByCampaign.get(toKey(c.campaignId)) || { sent: 0, replies: 0 };
        entry.sent += c.messagesSent;
        entry.replies += c.totalReplies;
        waByCampaign.set(toKey(c.campaignId), entry);
    }
    const voiceByCampaign = new Map<string, { calls: number; answered: number; leads: number }>();
    for (const c of voice.campaignBreakdown) {
        const entry = voiceByCampaign.get(toKey(c.campaignId)) || { calls: 0, answered: 0, leads: 0 };
        entry.calls += c.totalCalls;
        entry.answered += c.pickedUpCalls;
        entry.leads += c.uniqueLeads;
        voiceByCampaign.set(toKey(c.campaignId), entry);
    }

    const keys = new Set([...tallies.keys(), ...voiceByCampaign.keys()]);
    const campaigns: CampaignSummary[] = Array.from(keys).map(key => {
        const t = tallies.get(key) || emptyTally();
        const id = key === UNASSIGNED ? null : Number(key);
        const campaignName = id === null ? 'Unassigned leads' : resolveCampaignInfo(id, null).campaignName;
        const instantly = id === null
            ? null
            : resolveInstantlyStatusFromMap(id, `ScalePods Internal Outreach ${id}`, instantlyMap);
        const waCounts = waByCampaign.get(key);
        const voiceCounts = voiceByCampaign.get(key);
        // The Instantly status only describes email. A campaign that runs on
        // WhatsApp takes its status from the WhatsApp campaign settings.
        const isEmailCampaign = emailCampaigns.has(key);
        const isWhatsappCampaign = !isEmailCampaign && whatsappCampaigns.has(key);

        return {
            campaignId: key,
            campaignName,
            campaignAlias: resolveCampaignAliasFromMap(id, null, aliasMap),
            status: isWhatsappCampaign
                ? waStatusMap[key] ?? null
                : isEmailCampaign ? instantly?.campaignStatus ?? null : null,
            statusSource: isWhatsappCampaign ? 'whatsapp' as const : 'email' as const,
            instantlyStatus: instantly?.campaignStatus ?? null,
            instantlyCampaignId: instantly?.campaignId ?? null,
            emailAllTime: isEmailCampaign && instantly?.emailsSent
                ? { sent: instantly.emailsSent, replies: instantly.replies }
                : null,
            color: campaignColor(key),
            totalLeads: t.totalLeads,
            contacted: t.contacted,
            newLeads: t.newLeads,
            replied: t.replied,
            emailSent: t.emailSent,
            emailReplied: t.emailReplied,
            unsubscribed: t.unsubscribed,
            bounced: t.bounced,
            whatsappActive: t.whatsappActive,
            whatsappSent: waCounts?.sent ?? 0,
            whatsappReplies: waCounts?.replies ?? 0,
            whatsappFailed: t.whatsappFailed,
            // Leads that were actually called in the range. last_contacted_at is shared by
            // every channel, so counting on it made WhatsApp/email-contacted leads look "voice active".
            voiceActive: voiceCounts?.leads ?? 0,
            voiceCalls: voiceCounts?.calls ?? 0,
            voiceAnswered: voiceCounts?.answered ?? 0,
        };
    }).sort((a, b) => b.totalLeads - a.totalLeads);

    return { campaigns, whatsapp, voice };
}

// Cached, and shared between the totals and per-campaign calls the dashboard makes together.
export function getCampaignActivity(filters: { from?: string; to?: string }): Promise<CampaignActivity> {
    const fromIso = filters.from || '1970-01-01T00:00:00.000Z';
    const toIso = filters.to || '2099-12-31T23:59:59.999Z';
    return swrCache(`activity:${fromIso}|${toIso}`, () => computeActivity(fromIso, toIso));
}
