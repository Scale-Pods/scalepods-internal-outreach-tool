import { supabaseAdmin } from '@/lib/supabase';
import { swrCache } from '@/lib/swr-cache';
import { campaignColor, getCampaignAliasMap, resolveCampaignAliasFromMap, CampaignColor } from '@/lib/services/campaigns';
import { formatCampaignName, resolveCampaignInfo, parseSafeTimestamp } from '@/lib/services/campaign-whatsapp';

// All campaign-module voice data is sourced exclusively from vapi_call_logs
// where vapi_account = 'sarvam'. Campaign/lead attribution is resolved by
// matching customer_phone against outreach_leads, but only for the small set
// of phone numbers actually present in the (date-filtered) call rows — never
// a full-table fetch of outreach_leads.
const SARVAM_ACCOUNT = 'sarvam';

export const SARVAM_AGENT_NUMBERS = {
    indian: '+917965861257',
    us: '+18788795982',
} as const;

export function isIndianPhoneNumber(phone?: string | null): boolean {
    const cleaned = String(phone || '').trim().replace(/[^\d+]/g, '');
    if (!cleaned) return false;
    if (cleaned.startsWith('+91')) return true;
    if (cleaned.startsWith('+')) return false;
    const digits = cleaned.replace(/\D/g, '');
    if (digits.length === 12 && digits.startsWith('91')) return true;
    if (digits.length === 10 && /^[6-9]/.test(digits)) return true;
    return false;
}

export function resolveSarvamAgentRoute(customerPhone?: string | null): {
    region: 'India' | 'US';
    label: 'Indian Number' | 'US Number';
    agentPhone: string;
    ratePerMinuteInr: number;
} {
    const indian = isIndianPhoneNumber(customerPhone);
    return indian
        ? {
            region: 'India',
            label: 'Indian Number',
            agentPhone: SARVAM_AGENT_NUMBERS.indian,
            ratePerMinuteInr: 5,
        }
        : {
            region: 'US',
            label: 'US Number',
            agentPhone: SARVAM_AGENT_NUMBERS.us,
            ratePerMinuteInr: 8,
        };
}

export interface CampaignVoiceFilterParams {
    campaignIds?: string[];
    search?: string;
    from?: string;
    to?: string;
    status?: string;
    sentiment?: string; // 'all' | 'positive' | 'negative' | 'neutral' | 'unknown'
    direction?: string; // 'all' | 'inbound' | 'outbound'
    sort?: 'newest' | 'oldest' | 'longest' | 'shortest' | 'highest_cost';
    page?: number;
    pageSize?: number;
    callNumber?: number; // 1 | 2 | 3
}

export interface CampaignVoiceCall {
    id: string;
    callNumber: 1 | 2 | 3;
    leadId: string | null;
    leadName: string;
    phone: string;
    companyName: string | null;
    campaignId: number | null;
    campaignKey: string | null;
    campaignName: string;
    campaignAlias?: string | null;
    campaignColor: CampaignColor | 'slate';
    callDate: string | null;
    durationSeconds: number;
    status: string;
    sentiment: 'positive' | 'negative' | 'neutral' | 'unknown';
    rawSentiment: string | null;
    sentimentScore: number | null;
    summary: string | null;
    note: string | null;
    recordingUrl: string | null;
    transcript: string | null;
    isPickedUp: boolean;
    costUsd: number | null;
    source: 'sarvam';
    vapiCallId: string | null;
    assistantId?: string | null;
    agentPhone?: string | null;
    callRegion?: 'India' | 'US';
    ratePerMinuteInr?: number;
    callType: string | null;
    isInbound: boolean;
}

export interface CampaignVoiceOverviewStats {
    totalCalls: number;
    uniqueLeadsContacted: number;
    callsPickedUp: number;
    voicemailCalls: number;
    callsMissed: number;
    noAnswerCalls: number;
    busyCalls: number;
    positiveSentimentCalls: number;
    negativeSentimentCalls: number;
    neutralSentimentCalls: number;
    totalDurationSeconds: number;
    avgDurationSeconds: number;
    avgPickedUpDurationSeconds: number;
    totalCostUsd: number | null;
    pickupRate: number; // percentage
    voicemailRate: number; // percentage
    completionRate: number; // percentage
    inboundCalls: number;
    outboundCalls: number;
    inboundPickedUp: number;
    inboundRate: number; // percentage
    outcomeBreakdown: {
        status: string;
        count: number;
        pickedUp: boolean;
        voicemail: boolean;
    }[];
    campaignBreakdown: {
        campaignId: string;
        campaignName: string;
        campaignAlias?: string | null;
        campaignColor: CampaignColor | 'slate';
        totalCalls: number;
        uniqueLeads: number;
        pickedUpCalls: number;
        positiveCalls: number;
        avgDurationSeconds: number;
    }[];
    callNumberBreakdown: {
        callNumber: number;
        count: number;
        pickedUp: number;
        positive: number;
    }[];
    dailyVolume: {
        date: string;
        totalCalls: number;
        pickedUp: number;
        durationSeconds: number;
    }[];
    hourlyDistribution: {
        name: string;
        calls: number;
    }[];
}

export function classifyUnpickedStatus(status?: string | null): 'voicemail' | 'no_answer' | 'busy' | 'failed' | null {
    const s = String(status || '').toLowerCase().trim();
    if (!s) return null;
    if (s.includes('voicemail')) return 'voicemail';
    if (
        s.includes('no answer') ||
        s.includes('no_answer') ||
        s.includes('no-answer') ||
        s.includes('did-not-answer') ||
        s.includes('did not answer') ||
        s.includes('ring timeout') ||
        s.includes('ring_timeout') ||
        s.includes('timeout')
    ) {
        return 'no_answer';
    }
    if (s.includes('busy')) return 'busy';
    if (s.includes('failed') || s.includes('cancelled') || s.includes('canceled')) return 'failed';
    return null;
}

/**
 * Determines if a call was picked up by a live human.
 * Voicemail, no-answer / ring-timeout, busy, failed, and 0s calls are NEVER counted as picked up.
 */
export function isCallPickedUp(status?: string | null, durationSeconds: number = 0, replyTrack?: string | null): boolean {
    if (classifyUnpickedStatus(status) !== null) {
        return false;
    }
    if (replyTrack && String(replyTrack).toLowerCase().includes('picked')) return true;
    if (durationSeconds > 0) return true;
    const s = String(status || '').toLowerCase().trim();
    return s.includes('completed') || s.includes('connected') || s.includes('answered') || s.includes('in-progress');
}

/** Extracts numeric confidence score from text if explicitly present, e.g. "(0.80)" or "sentiment: positive (0.85)" */
export function extractSentimentScore(text?: string | null): number | null {
    if (!text) return null;
    const match = text.match(/\((\d+(\.\d+)?)\)/) || text.match(/sentiment:\s*\w+\s*\((\d+(\.\d+)?)\)/i);
    return match ? parseFloat(match[1]) : null;
}

/**
 * Normalizes voice sentiment string into positive, negative, neutral or unknown.
 * Prefers structured outreach_leads.call_X_sentiment when available, and otherwise
 * derives sentiment from vapi_call_logs.summary with explicit sentiment markers
 * prioritized over heuristic intent/temperature cues.
 */
export function normalizeVoiceSentiment(sentimentRaw?: string | null, noteRaw?: string | null): {
    category: 'positive' | 'negative' | 'neutral' | 'unknown';
    score: number | null;
    raw: string | null;
} {
    const raw =
        sentimentRaw !== null && sentimentRaw !== undefined && String(sentimentRaw).trim() !== ''
            ? String(sentimentRaw).trim()
            : null;
    const note = noteRaw ? String(noteRaw).trim() : '';

    const score = extractSentimentScore(raw) ?? extractSentimentScore(note);

    if (raw) {
        const lowerRaw = raw.toLowerCase();
        // Check negative cues before positive substring matches (e.g. "not interested" contains "interested").
        if (
            lowerRaw === 'negative' ||
            lowerRaw.includes('negative') ||
            lowerRaw.includes('not interested') ||
            lowerRaw.includes('unsubscribe') ||
            lowerRaw.includes('dnd') ||
            lowerRaw.includes('wrong number')
        ) {
            return { category: 'negative', score, raw };
        }
        if (
            lowerRaw === 'neutral' ||
            lowerRaw.includes('neutral') ||
            lowerRaw.includes('general inquiry') ||
            lowerRaw.includes('information only') ||
            lowerRaw.includes('information_only')
        ) {
            return { category: 'neutral', score, raw };
        }
        if (
            lowerRaw === 'positive' ||
            lowerRaw.includes('positive') ||
            lowerRaw.includes('interested') ||
            lowerRaw.includes('callback') ||
            lowerRaw.includes('expression of interest')
        ) {
            return { category: 'positive', score, raw };
        }
        return { category: 'neutral', score, raw };
    }

    if (note) {
        const lowerNote = note.toLowerCase();

        // 1. Explicit sentiment labels take precedence over intent/temperature heuristics.
        if (/\bsentiment:\s*\**\s*negative\b/.test(lowerNote)) {
            return { category: 'negative', score, raw: null };
        }
        if (/\bsentiment:\s*\**\s*neutral\b/.test(lowerNote)) {
            return { category: 'neutral', score, raw: null };
        }
        if (/\bsentiment:\s*\**\s*positive\b/.test(lowerNote)) {
            return { category: 'positive', score, raw: null };
        }

        // 2. Explicit negative heuristics before positive substring checks.
        if (
            lowerNote.includes('not interested') ||
            lowerNote.includes('dnd') ||
            lowerNote.includes('wrong number')
        ) {
            return { category: 'negative', score, raw: null };
        }

        // 3. Strong positive heuristics (hot temperature / interested intent or emotion).
        if (
            lowerNote.includes('lead temperature: hot') ||
            lowerNote.includes('intent: interested') ||
            lowerNote.includes('emotions: interested')
        ) {
            return { category: 'positive', score, raw: null };
        }

        // 4. Neutral heuristics (warm without explicit positive intent stays neutral).
        if (
            lowerNote.includes('lead temperature: warm') ||
            lowerNote.includes('lead temperature: cold') ||
            lowerNote.includes('no_response') ||
            lowerNote.includes('information_only') ||
            lowerNote.includes('information only')
        ) {
            return { category: 'neutral', score, raw: null };
        }
    }

    return { category: 'unknown', score: null, raw: null };
}

/** Status labels written by the call-analysis workflow (vapi_call_logs.status / outreach_leads.call_N_status). */
export const WORKFLOW_OUTCOMES = new Set([
    'callback requested',
    'interested',
    'wants pricing',
    'information only',
    'hesitant',
    'not interested',
    'wrong person',
    'do not call',
    'no response',
    'gatekeeper',
    'complaint',
    'answered',
    'failed',
]);

/** Outcomes that signal a lead worth following up (used by the "Convertible" export filter and hot-lead alerts). */
export const CONVERTIBLE_OUTCOMES = new Set([
    'callback requested',
    'interested',
    'wants pricing',
    'information only',
]);

function normalizeOutcomeStatus(status?: string | null): string {
    return String(status || '').toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function last10Digits(phone?: string | null): string {
    return String(phone || '').replace(/\D/g, '').slice(-10);
}

function allDigits(phone?: string | null): string {
    return String(phone || '').replace(/\D/g, '');
}

/** Country-aware phone matching. A lead number stored WITH its country code only matches a
 *  call to the exact same full digit string (so +44 7x… never matches +91 7x… sharing the
 *  same last 10 digits). A lead number stored WITHOUT a country code (8-10 digits) matches by
 *  suffix, as before. Leads that belong to a campaign win over campaign-less rows. */
function createLeadPhoneIndex() {
    const full = new Map<string, any>();
    const short = new Map<string, any>();
    return {
        register(lead: any, phone?: string | null) {
            const d = allDigits(phone);
            if (d.length < 8) return;
            const map = d.length <= 10 ? short : full;
            const cur = map.get(d);
            if (!cur || (cur.campaign_id == null && lead.campaign_id != null)) map.set(d, lead);
        },
        find(phone?: string | null): any | undefined {
            const d = allDigits(phone);
            if (d.length < 8) return undefined;
            return full.get(d) || short.get(d.slice(-10)) || short.get(d.slice(-9)) || short.get(d.slice(-8));
        },
    };
}

/** Fetches sarvam call rows from vapi_call_logs with date filtering pushed to Postgres,
 *  then resolves campaign/lead attribution via a small targeted outreach_leads lookup
 *  scoped only to the phone numbers present in that result set. */
function fetchSarvamCallsWithAttribution(filters: Pick<CampaignVoiceFilterParams, 'from' | 'to'>): Promise<CampaignVoiceCall[]> {
    return swrCache(`voice-calls:${filters.from}|${filters.to}`, () => loadSarvamCallsWithAttribution(filters));
}

async function loadSarvamCallsWithAttribution(filters: Pick<CampaignVoiceFilterParams, 'from' | 'to'>): Promise<CampaignVoiceCall[]> {
    // Supabase caps a response at 1000 rows, so page through the results.
    const rows: any[] = [];
    for (let offset = 0; offset < 20000; offset += 1000) {
        let query = supabaseAdmin
            .from('vapi_call_logs')
            .select('id, started_at, customer_phone, customer_name, duration_seconds, status, cost_usd, summary, recording_url, transcript, created_at, vapi_account, assistantId, type')
            .ilike('vapi_account', SARVAM_ACCOUNT)
            .order('started_at', { ascending: true })
            .order('id', { ascending: true })
            .range(offset, offset + 999);

        if (filters.from) query = query.gte('created_at', filters.from);
        if (filters.to) query = query.lte('created_at', filters.to);

        const { data, error } = await query;
        if (error) {
            console.error('[campaign-voice] vapi_call_logs fetch error:', error);
            throw new Error(error.message || 'Failed to fetch vapi_call_logs');
        }
        rows.push(...(data || []));
        if ((data || []).length < 1000) break;
    }

    // Each lead's call_N_ref names the vapi_call_logs row for that attempt.
    const calledLeads: any[] = [];
    for (let offset = 0; offset < 20000; offset += 1000) {
        const { data, error } = await supabaseAdmin
            .from('outreach_leads')
            .select('id, full_name, first_name, last_name, mobile_number, company_name, campaign_id, campaign_key, assigned_lead, call_1_date, call_1_status, call_1_sentiment, call_1_note, call_1_ref, call_2_date, call_2_status, call_2_sentiment, call_2_note, call_2_ref, call_3_date, call_3_status, call_3_sentiment, call_3_note, call_3_ref')
            .or('call_1_date.not.is.null,call_2_date.not.is.null,call_3_date.not.is.null')
            .order('id', { ascending: true })
            .range(offset, offset + 999);
        if (error) throw new Error(error.message || 'Failed to fetch lead call attempts');
        calledLeads.push(...(data || []));
        if ((data || []).length < 1000) break;
    }
    const slotByRef = new Map<string, { lead: any; callNumber: 1 | 2 | 3 }>();
    calledLeads.forEach(lead => {
        ([1, 2, 3] as const).forEach(callNumber => {
            const ref = lead[`call_${callNumber}_ref`];
            if (ref) slotByRef.set(String(ref), { lead, callNumber });
        });
    });

    // Only calls NOT referenced by a lead slot need a phone fallback. The fallback is
    // country-aware (full number incl. country code), never a bare last-10-digit match.
    const phoneIndex = createLeadPhoneIndex();
    calledLeads.forEach(l => phoneIndex.register(l, l.mobile_number));
    const phoneDigitsSet = new Set<string>();
    rows.forEach(r => {
        if (slotByRef.has(String(r.id))) return;
        if (phoneIndex.find(r.customer_phone)) return;
        const digits = last10Digits(r.customer_phone);
        if (digits.length >= 7) phoneDigitsSet.add(digits);
    });
    // Phone search is slow, so only run it for numbers the called leads don't cover.
    const phoneDigitsList = Array.from(phoneDigitsSet);
    const PHONE_CHUNK_SIZE = 40;
    const phoneChunks: string[][] = [];
    for (let i = 0; i < phoneDigitsList.length; i += PHONE_CHUNK_SIZE) {
        phoneChunks.push(phoneDigitsList.slice(i, i + PHONE_CHUNK_SIZE));
    }

    const [chunkResults, aliasMap] = await Promise.all([
        Promise.all(
            phoneChunks.map(chunk =>
                supabaseAdmin
                    .from('outreach_leads')
                    .select('id, full_name, first_name, last_name, mobile_number, mobile_number_2, company_phone, company_name, campaign_id, campaign_key, assigned_lead, call_1_sentiment, call_2_sentiment, call_3_sentiment, call_1_note, call_2_note, call_3_note')
                    .or(
                        chunk
                            .map(d => [`mobile_number.ilike.%${d}`, `mobile_number_2.ilike.%${d}`, `company_phone.ilike.%${d}`].join(','))
                            .join(',')
                    )
                    .limit(1000)
            )
        ),
        getCampaignAliasMap(),
    ]);

    for (const res of chunkResults) {
        if (res.error) {
            console.error('[campaign-voice] outreach_leads attribution lookup error:', res.error.message || JSON.stringify(res.error));
            continue;
        }
        (res.data || []).forEach((l: any) => {
            [l.mobile_number, l.mobile_number_2, l.company_phone].forEach(p => phoneIndex.register(l, p));
        });
    }

    // Rank calls to the same phone number chronologically to derive a "touch" number (1/2/3+).
    const touchCounters = new Map<string, number>();

    const logged = rows.map(r => {
        const slot = slotByRef.get(String(r.id));
        if (slot) return mapVapiRowToCall(r, slot.lead, slot.callNumber, aliasMap);

        const digits = allDigits(r.customer_phone);
        const lead = digits ? phoneIndex.find(r.customer_phone) : undefined;

        const touchIndex = (touchCounters.get(digits) || 0) + 1;
        touchCounters.set(digits, touchIndex);
        const callNumber = (Math.min(touchIndex, 3) as 1 | 2 | 3);

        // Not referenced by any attempt slot, so don't borrow another attempt's sentiment/note.
        const identity = lead && { ...lead, call_1_sentiment: null, call_2_sentiment: null, call_3_sentiment: null, call_1_note: null, call_2_note: null, call_3_note: null };
        return mapVapiRowToCall(r, identity, callNumber, aliasMap);
    });

    // Attempts that failed before a call log was written exist only on the lead.
    const loggedIds = new Set(rows.map(r => String(r.id)));
    const fromMs = filters.from ? parseSafeTimestamp(filters.from) : -Infinity;
    const toMs = filters.to ? parseSafeTimestamp(filters.to) : Infinity;
    const unlogged: CampaignVoiceCall[] = [];
    calledLeads.forEach(lead => {
        ([1, 2, 3] as const).forEach(callNumber => {
            const date = lead[`call_${callNumber}_date`];
            const ref = lead[`call_${callNumber}_ref`];
            const status = lead[`call_${callNumber}_status`];
            // Only failures: other statuses may belong to logs outside this range or account.
            if (!date || String(status).toLowerCase() !== 'failed' || loggedIds.has(String(ref))) return;
            const t = parseSafeTimestamp(date);
            if (t < fromMs || t > toMs) return;
            unlogged.push(mapVapiRowToCall({
                id: ref || `${lead.id}-call-${callNumber}`,
                started_at: new Date(t).toISOString(),
                customer_phone: lead.mobile_number,
                status,
                summary: lead[`call_${callNumber}_note`],
            }, lead, callNumber, aliasMap));
        });
    });

    return [...logged, ...unlogged].sort((a, b) => parseSafeTimestamp(b.callDate) - parseSafeTimestamp(a.callDate));
}

/** Maps a single vapi_call_logs row (+ its resolved outreach_leads attribution, if any)
 *  into the shared CampaignVoiceCall shape. Used by both the bulk fetch above and the
 *  targeted single-lead lookup (getCampaignVoiceCallByLeadId) below. */
function mapVapiRowToCall(r: any, lead: any | undefined, callNumber: 1 | 2 | 3, aliasMap: Record<string, string> = {}): CampaignVoiceCall {
    const rawCampaignId = lead?.campaign_id !== undefined && lead?.campaign_id !== null ? Number(lead.campaign_id) : null;
    const { campaignId, campaignKey, campaignName, color } = resolveCampaignInfo(rawCampaignId, lead?.campaign_key || null);
    const campaignAlias = resolveCampaignAliasFromMap(campaignId, campaignKey, aliasMap, lead?.assigned_lead);

    const rawDuration = r.duration_seconds !== null && r.duration_seconds !== undefined ? Number(r.duration_seconds) : 0;
    const durationSeconds = rawDuration > 0 ? Math.round(rawDuration) : 0;
    const route = resolveSarvamAgentRoute(r.customer_phone);

    const rawTouchSentiment =
        callNumber === 1
            ? lead?.call_1_sentiment
            : callNumber === 2
                ? lead?.call_2_sentiment
                : callNumber === 3
                    ? lead?.call_3_sentiment
                    : null;
    const leadSentimentRaw =
        rawTouchSentiment !== null && rawTouchSentiment !== undefined && String(rawTouchSentiment).trim() !== ''
            ? String(rawTouchSentiment).trim()
            : null;

    const rawTouchNote =
        callNumber === 1
            ? lead?.call_1_note
            : callNumber === 2
                ? lead?.call_2_note
                : callNumber === 3
                    ? lead?.call_3_note
                    : null;
    const touchNote =
        rawTouchNote !== null && rawTouchNote !== undefined && String(rawTouchNote).trim() !== ''
            ? String(rawTouchNote).trim()
            : null;

    const { category, score, raw } = normalizeVoiceSentiment(leadSentimentRaw, r.summary);
    const isPicked = isCallPickedUp(r.status, rawDuration);

    const storedCost = r.cost_usd !== null && r.cost_usd !== undefined ? Number(r.cost_usd) : null;
    const computedCost =
        storedCost !== null
            ? storedCost
            : rawDuration > 0
                ? Math.round(((rawDuration / 60) * route.ratePerMinuteInr) * 100) / 100
                : null;

    return {
        id: r.id,
        callNumber,
        leadId: lead?.id ?? null,
        leadName: lead
            ? (lead.full_name || [lead.first_name, lead.last_name].filter(Boolean).join(' ') || 'Unknown Lead')
            : (r.customer_name || 'Unknown Lead'),
        phone: r.customer_phone || '—',
        companyName: lead?.company_name || null,
        campaignId,
        campaignKey,
        campaignName,
        campaignAlias,
        campaignColor: color,
        callDate: r.started_at || r.created_at,
        durationSeconds,
        status: r.status || 'Completed',
        sentiment: category,
        rawSentiment: raw,
        sentimentScore: score,
        summary: r.summary || null,
        note: touchNote,
        recordingUrl: r.recording_url || null,
        transcript: r.transcript || null,
        isPickedUp: isPicked,
        costUsd: computedCost,
        source: 'sarvam',
        vapiCallId: r.id,
        assistantId: r.assistantId || null,
        agentPhone: route.agentPhone,
        callRegion: route.region,
        ratePerMinuteInr: route.ratePerMinuteInr,
        callType: r.type || null,
        isInbound: String(r.type || '').toLowerCase() === 'inboundphonecall',
    } satisfies CampaignVoiceCall;
}

/** Lightweight aggregate: total Sarvam voice cost (stored in cost_usd, but the actual
 *  currency for sarvam rows is INR) and call count, across every vapi_call_logs row
 *  where vapi_account = 'sarvam'. Used by the master dashboard's cost card — pulls only
 *  the cost_usd column, never full rows or outreach_leads attribution. */
export async function getSarvamCostSummary(): Promise<{ totalCostInr: number; totalCalls: number }> {
    const { data, error, count } = await supabaseAdmin
        .from('vapi_call_logs')
        .select('cost_usd', { count: 'exact' })
        .ilike('vapi_account', SARVAM_ACCOUNT)
        .limit(10000);

    if (error) {
        console.error('[campaign-voice] getSarvamCostSummary error:', error);
        throw new Error(error.message || 'Failed to fetch Sarvam cost summary');
    }

    const rows = data || [];
    const totalCostInr = rows.reduce((sum, r) => sum + (r.cost_usd !== null && r.cost_usd !== undefined ? Number(r.cost_usd) : 0), 0);

    return { totalCostInr, totalCalls: count ?? rows.length };
}

/** Targeted lookup for a single lead's most recent call by outreach_leads.id — used
 *  for the public shareable call-details link. Scoped to one lead's phone numbers
 *  only, never a bulk fetch. */
export async function getCampaignVoiceCallByLeadId(leadId: string): Promise<{
    lead: { id: string; name: string; phone: string; companyName: string | null } | null;
    call: CampaignVoiceCall | null;
    calls: CampaignVoiceCall[];
}> {
    const [{ data: lead, error: leadErr }, aliasMap] = await Promise.all([
        supabaseAdmin
            .from('outreach_leads')
            .select('id, full_name, first_name, last_name, mobile_number, mobile_number_2, company_phone, company_name, campaign_id, campaign_key, assigned_lead, call_1_sentiment, call_2_sentiment, call_3_sentiment, call_1_note, call_2_note, call_3_note, call_1_ref, call_2_ref, call_3_ref')
            .eq('id', leadId)
            .maybeSingle(),
        getCampaignAliasMap(),
    ]);

    if (leadErr) {
        console.error('[campaign-voice] getCampaignVoiceCallByLeadId lead lookup error:', leadErr);
    }
    if (!lead) {
        return { lead: null, call: null, calls: [] };
    }

    const leadSummary = {
        id: lead.id,
        name: lead.full_name || [lead.first_name, lead.last_name].filter(Boolean).join(' ') || 'Unknown Lead',
        phone: lead.mobile_number || lead.mobile_number_2 || lead.company_phone || '—',
        companyName: lead.company_name || null,
    };

    // 1) Calls this exact lead made: the call_N_ref slots name the vapi_call_logs rows.
    //    A lead that shares a phone number with another lead (e.g. in two campaigns) only
    //    ever sees its own calls here.
    const slotRefs: { id: string; callNumber: 1 | 2 | 3 }[] = ([1, 2, 3] as const)
        .map(n => ({ id: String((lead as any)[`call_${n}_ref`] || ''), callNumber: n }))
        .filter(x => x.id);
    if (slotRefs.length > 0) {
        const { data: refRows, error: refErr } = await supabaseAdmin
            .from('vapi_call_logs')
            .select('id, started_at, customer_phone, customer_name, duration_seconds, status, cost_usd, summary, recording_url, transcript, created_at, vapi_account, assistantId, type')
            .in('id', slotRefs.map(x => x.id));
        if (refErr) {
            console.error('[campaign-voice] getCampaignVoiceCallByLeadId ref lookup error:', refErr);
            throw new Error(refErr.message || 'Failed to fetch call for lead');
        }
        const numberById = new Map(slotRefs.map(x => [x.id, x.callNumber] as const));
        const refCalls = (refRows || [])
            .map(r => mapVapiRowToCall(r, lead, numberById.get(String(r.id)) || 1, aliasMap))
            .sort((a, b) => parseSafeTimestamp(b.callDate) - parseSafeTimestamp(a.callDate));
        if (refCalls.length > 0) return { lead: leadSummary, call: refCalls[0], calls: refCalls };
    }

    // 2) No linked calls yet: fall back to the lead's own numbers, matched on the FULL
    //    number (country code included), never on the last 10 digits alone.
    const phoneDigitsSet = new Set<string>();
    const ownDigits = new Set<string>();
    [lead.mobile_number, lead.mobile_number_2, lead.company_phone].forEach(p => {
        const d = last10Digits(p);
        if (d.length >= 7) phoneDigitsSet.add(d);
        const a = allDigits(p);
        if (a.length >= 8) ownDigits.add(a);
    });

    if (phoneDigitsSet.size === 0) {
        return { lead: leadSummary, call: null, calls: [] };
    }

    const orClauses = Array.from(phoneDigitsSet).map(d => `customer_phone.ilike.%${d}`).join(',');

    const { data: rows, error } = await supabaseAdmin
        .from('vapi_call_logs')
        .select('id, started_at, customer_phone, customer_name, duration_seconds, status, cost_usd, summary, recording_url, transcript, created_at, vapi_account, assistantId, type')
        .ilike('vapi_account', SARVAM_ACCOUNT)
        .or(orClauses)
        .order('started_at', { ascending: true })
        .limit(50);

    if (error) {
        console.error('[campaign-voice] getCampaignVoiceCallByLeadId calls lookup error:', error);
        throw new Error(error.message || 'Failed to fetch call for lead');
    }

    const samePerson = (customerPhone?: string | null) => {
        const c = allDigits(customerPhone);
        return Array.from(ownDigits).some(o => (o.length <= 10 ? c.endsWith(o) : c === o));
    };

    const calls = (rows || [])
        .filter(r => samePerson(r.customer_phone))
        .map((r, idx) => mapVapiRowToCall(r, lead, (Math.min(idx + 1, 3) as 1 | 2 | 3), aliasMap))
        .sort((a, b) => parseSafeTimestamp(b.callDate) - parseSafeTimestamp(a.callDate));

    return { lead: leadSummary, call: calls[0] || null, calls };
}

/** Targeted lookup for a single lead's calls by trailing phone digits — used as
 *  deep-link fallback when leadId is missing or unlinked in vapi_call_logs. */
export async function getCampaignVoiceCallByPhone(phone: string): Promise<{
    lead: { id: string; name: string; phone: string; companyName: string | null } | null;
    call: CampaignVoiceCall | null;
    calls: CampaignVoiceCall[];
}> {
    const digits = last10Digits(phone);
    if (digits.length < 7) {
        return { lead: null, call: null, calls: [] };
    }

    const [{ data: rows, error }, { data: matchedLead }, aliasMap] = await Promise.all([
        supabaseAdmin
            .from('vapi_call_logs')
            .select('id, started_at, customer_phone, customer_name, duration_seconds, status, cost_usd, summary, recording_url, transcript, created_at, vapi_account, assistantId, type')
            .ilike('vapi_account', SARVAM_ACCOUNT)
            .ilike('customer_phone', `%${digits}`)
            .order('started_at', { ascending: true })
            .limit(50),
        supabaseAdmin
            .from('outreach_leads')
            .select('id, full_name, first_name, last_name, mobile_number, mobile_number_2, company_phone, company_name, campaign_id, campaign_key, assigned_lead, call_1_sentiment, call_2_sentiment, call_3_sentiment, call_1_note, call_2_note, call_3_note')
            .or(`mobile_number.ilike.%${digits},mobile_number_2.ilike.%${digits},company_phone.ilike.%${digits}`)
            .order('last_contacted_at', { ascending: false, nullsFirst: false })
            .limit(1)
            .maybeSingle(),
        getCampaignAliasMap(),
    ]);

    if (error) {
        console.error('[campaign-voice] getCampaignVoiceCallByPhone calls lookup error:', error);
        throw new Error(error.message || 'Failed to fetch call by phone');
    }

    const wanted = allDigits(phone);
    const calls = (rows || [])
        .filter(r => wanted.length <= 10 || allDigits(r.customer_phone) === wanted)
        .map((r, idx) => mapVapiRowToCall(r, matchedLead || undefined, (Math.min(idx + 1, 3) as 1 | 2 | 3), aliasMap))
        .sort((a, b) => parseSafeTimestamp(b.callDate) - parseSafeTimestamp(a.callDate));

    const leadSummary = matchedLead
        ? {
            id: matchedLead.id,
            name: matchedLead.full_name || [matchedLead.first_name, matchedLead.last_name].filter(Boolean).join(' ') || 'Unknown Lead',
            phone: matchedLead.mobile_number || matchedLead.mobile_number_2 || matchedLead.company_phone || phone,
            companyName: matchedLead.company_name || null,
        }
        : null;

    return { lead: leadSummary, call: calls[0] || null, calls };
}

/** Filters a list of campaign voice calls using provided parameters (date range is
 *  already applied at the DB level by fetchSarvamCallsWithAttribution). */
export function filterCampaignVoiceCalls(calls: CampaignVoiceCall[], filters: CampaignVoiceFilterParams = {}): CampaignVoiceCall[] {
    return calls.filter(c => {
        if (filters.campaignIds && filters.campaignIds.length > 0) {
            const cId = c.campaignId !== null && c.campaignId !== undefined ? String(c.campaignId) : 'unknown';
            const cKey = (c.campaignKey || '').toLowerCase();
            const matches = filters.campaignIds.some(fId => {
                const f = fId.trim().toLowerCase();
                return f === cId.toLowerCase() || f === cKey || (f === 'unknown' && (c.campaignId === null || c.campaignId === undefined));
            });
            if (!matches) return false;
        }

        if (filters.search && filters.search.trim()) {
            const q = filters.search.trim().toLowerCase();
            const phoneDigits = q.replace(/\D/g, '');
            const callDigits = c.phone.replace(/\D/g, '');
            const textMatch =
                c.leadName.toLowerCase().includes(q) ||
                (c.companyName && c.companyName.toLowerCase().includes(q)) ||
                (c.summary && c.summary.toLowerCase().includes(q)) ||
                c.status.toLowerCase().includes(q);
            const digitsMatch = phoneDigits && callDigits.includes(phoneDigits);
            if (!textMatch && !digitsMatch) return false;
        }

        if (filters.callNumber && c.callNumber !== filters.callNumber) {
            return false;
        }

        if (filters.status && filters.status !== 'all') {
            const s = filters.status.toLowerCase().trim();
            const unpickedKind = classifyUnpickedStatus(c.status);
            const outcome = normalizeOutcomeStatus(c.status);
            switch (s) {
                case 'picked_up':
                    if (!c.isPickedUp) return false;
                    break;
                case 'voicemail':
                    if (unpickedKind !== 'voicemail') return false;
                    break;
                case 'no_answer':
                    if (unpickedKind !== 'no_answer') return false;
                    break;
                case 'busy':
                    if (unpickedKind !== 'busy') return false;
                    break;
                case 'missed':
                    if (c.isPickedUp || unpickedKind === 'voicemail') return false;
                    break;
                case 'not_picked_up':
                    if (c.isPickedUp) return false;
                    break;
                case 'convertible':
                    if (!CONVERTIBLE_OUTCOMES.has(outcome)) return false;
                    break;
                default:
                    // Workflow outcomes (Callback requested, Interested, Not interested...) must match
                    // exactly, otherwise "interested" would also match "not interested".
                    if (WORKFLOW_OUTCOMES.has(normalizeOutcomeStatus(s))) {
                        if (outcome !== normalizeOutcomeStatus(s)) return false;
                    } else if (!c.status.toLowerCase().includes(s)) {
                        return false;
                    }
            }
        }

        if (filters.sentiment && filters.sentiment !== 'all') {
            const sf = filters.sentiment.toLowerCase().trim();
            if (sf === 'dnd') {
                // "dnd" is stored as raw sentiment; the normalized category folds it into negative.
                const isDnd = String(c.rawSentiment || '').toLowerCase() === 'dnd' || normalizeOutcomeStatus(c.status) === 'do not call';
                if (!isDnd) return false;
            } else if (c.sentiment !== sf) {
                return false;
            }
        }

        if (filters.direction && filters.direction !== 'all') {
            const d = filters.direction.toLowerCase();
            if (d === 'inbound' && !c.isInbound) return false;
            if (d === 'outbound' && c.isInbound) return false;
        }

        return true;
    });
}

/** Pure aggregation step — never re-fetches, so callers that already hold a
 *  filtered call list (e.g. getCampaignVoiceAnalytics) can reuse it instead
 *  of hitting Postgres twice. */
function computeOverviewStats(filtered: CampaignVoiceCall[]): CampaignVoiceOverviewStats {
    let totalCalls = filtered.length;
    let callsPickedUp = 0;
    let voicemailCalls = 0;
    let callsMissed = 0;
    let noAnswerCalls = 0;
    let busyCalls = 0;
    let positiveSentimentCalls = 0;
    let negativeSentimentCalls = 0;
    let neutralSentimentCalls = 0;
    let totalDurationSeconds = 0;
    let pickedUpDurationSeconds = 0;
    let hasCostData = false;
    let totalCostUsd = 0;
    let inboundCalls = 0;
    let inboundPickedUp = 0;

    const uniqueLeadsSet = new Set<string>();
    const outcomeCounters: Record<string, { status: string; count: number; pickedUp: boolean; voicemail: boolean }> = {};

    const campaignMap: Record<string, {
        campaignId: string;
        campaignName: string;
        campaignAlias?: string | null;
        campaignColor: CampaignColor | 'slate';
        totalCalls: number;
        leadsSet: Set<string>;
        pickedUpCalls: number;
        positiveCalls: number;
        totalDurationSeconds: number;
    }> = {};

    const callNumberMap: Record<number, { count: number; pickedUp: number; positive: number }> = {
        1: { count: 0, pickedUp: 0, positive: 0 },
        2: { count: 0, pickedUp: 0, positive: 0 },
        3: { count: 0, pickedUp: 0, positive: 0 },
    };

    const dailyMap: Record<string, { date: string; totalCalls: number; pickedUp: number; durationSeconds: number }> = {};
    const hourMap: Record<number, number> = {};
    for (let h = 0; h < 24; h++) hourMap[h] = 0;

    filtered.forEach(c => {
        uniqueLeadsSet.add(c.leadId || c.phone);

        const unpickedKind = classifyUnpickedStatus(c.status);
        const isVoicemail = unpickedKind === 'voicemail';

        if (c.isPickedUp) {
            callsPickedUp++;
            pickedUpDurationSeconds += c.durationSeconds;
        } else if (isVoicemail) {
            voicemailCalls++;
        } else {
            callsMissed++;
            if (unpickedKind === 'no_answer') noAnswerCalls++;
            else if (unpickedKind === 'busy') busyCalls++;
        }

        const statusLabel = c.status || 'Unknown';
        if (!outcomeCounters[statusLabel]) {
            outcomeCounters[statusLabel] = {
                status: statusLabel,
                count: 0,
                pickedUp: c.isPickedUp,
                voicemail: isVoicemail,
            };
        }
        outcomeCounters[statusLabel].count++;

        if (c.isInbound) {
            inboundCalls++;
            if (c.isPickedUp) inboundPickedUp++;
        }

        if (c.sentiment === 'positive') positiveSentimentCalls++;
        else if (c.sentiment === 'negative') negativeSentimentCalls++;
        else if (c.sentiment === 'neutral') neutralSentimentCalls++;

        totalDurationSeconds += c.durationSeconds;
        if (c.costUsd !== null && c.costUsd !== undefined) {
            hasCostData = true;
            totalCostUsd += c.costUsd;
        }

        const cKey = c.campaignId !== null && c.campaignId !== undefined ? String(c.campaignId) : (c.campaignKey || 'unknown');
        if (!campaignMap[cKey]) {
            campaignMap[cKey] = {
                campaignId: cKey,
                campaignName: c.campaignName,
                campaignAlias: c.campaignAlias ?? null,
                campaignColor: c.campaignColor,
                totalCalls: 0,
                leadsSet: new Set(),
                pickedUpCalls: 0,
                positiveCalls: 0,
                totalDurationSeconds: 0,
            };
        } else if (!campaignMap[cKey].campaignAlias && c.campaignAlias) {
            campaignMap[cKey].campaignAlias = c.campaignAlias;
        }
        campaignMap[cKey].totalCalls++;
        campaignMap[cKey].leadsSet.add(c.leadId || c.phone);
        if (c.isPickedUp) campaignMap[cKey].pickedUpCalls++;
        if (c.sentiment === 'positive') campaignMap[cKey].positiveCalls++;
        campaignMap[cKey].totalDurationSeconds += c.durationSeconds;

        if (callNumberMap[c.callNumber]) {
            callNumberMap[c.callNumber].count++;
            if (c.isPickedUp) callNumberMap[c.callNumber].pickedUp++;
            if (c.sentiment === 'positive') callNumberMap[c.callNumber].positive++;
        }

        if (c.callDate) {
            const d = new Date(c.callDate);
            if (!isNaN(d.getTime())) {
                const dayKey = d.toLocaleDateString([], { month: 'short', day: 'numeric' });
                if (!dailyMap[dayKey]) {
                    dailyMap[dayKey] = { date: dayKey, totalCalls: 0, pickedUp: 0, durationSeconds: 0 };
                }
                dailyMap[dayKey].totalCalls++;
                if (c.isPickedUp) dailyMap[dayKey].pickedUp++;
                dailyMap[dayKey].durationSeconds += c.durationSeconds;

                const hour = d.getHours();
                hourMap[hour] = (hourMap[hour] || 0) + 1;
            }
        }
    });

    const uniqueLeadsContacted = uniqueLeadsSet.size;
    const avgDurationSeconds = totalCalls > 0 ? Math.round(totalDurationSeconds / totalCalls) : 0;
    const avgPickedUpDurationSeconds = callsPickedUp > 0 ? Math.round(pickedUpDurationSeconds / callsPickedUp) : 0;
    const pickupRate = totalCalls > 0 ? Math.round((callsPickedUp / totalCalls) * 1000) / 10 : 0;
    const voicemailRate = totalCalls > 0 ? Math.round((voicemailCalls / totalCalls) * 1000) / 10 : 0;
    const completedCount = filtered.filter(c => c.isPickedUp).length;
    const completionRate = totalCalls > 0 ? Math.round((completedCount / totalCalls) * 1000) / 10 : 0;
    const outboundCalls = totalCalls - inboundCalls;
    const inboundRate = totalCalls > 0 ? Math.round((inboundCalls / totalCalls) * 1000) / 10 : 0;
    const outcomeBreakdown = Object.values(outcomeCounters).sort((a, b) => b.count - a.count);

    const campaignBreakdown = Object.values(campaignMap).map(c => ({
        campaignId: c.campaignId,
        campaignName: c.campaignName,
        campaignAlias: c.campaignAlias ?? null,
        campaignColor: c.campaignColor,
        totalCalls: c.totalCalls,
        uniqueLeads: c.leadsSet.size,
        pickedUpCalls: c.pickedUpCalls,
        positiveCalls: c.positiveCalls,
        avgDurationSeconds: c.totalCalls > 0 ? Math.round(c.totalDurationSeconds / c.totalCalls) : 0,
    }));

    const callNumberBreakdown = Object.entries(callNumberMap).map(([slot, data]) => ({
        callNumber: Number(slot),
        count: data.count,
        pickedUp: data.pickedUp,
        positive: data.positive,
    }));

    const dailyVolume = Object.values(dailyMap).slice(-14);
    const hourlyDistribution = Object.entries(hourMap).map(([h, count]) => ({
        name: `${h.padStart(2, '0')}:00`,
        calls: count,
    }));

    return {
        totalCalls,
        uniqueLeadsContacted,
        callsPickedUp,
        voicemailCalls,
        callsMissed,
        noAnswerCalls,
        busyCalls,
        positiveSentimentCalls,
        negativeSentimentCalls,
        neutralSentimentCalls,
        totalDurationSeconds,
        avgDurationSeconds,
        avgPickedUpDurationSeconds,
        totalCostUsd: hasCostData ? Math.round(totalCostUsd * 100) / 100 : null,
        pickupRate,
        voicemailRate,
        completionRate,
        inboundCalls,
        outboundCalls,
        inboundPickedUp,
        inboundRate,
        outcomeBreakdown,
        campaignBreakdown,
        callNumberBreakdown,
        dailyVolume,
        hourlyDistribution,
    };
}

/** Fetches Overview statistics dynamically for Campaign Voice (sarvam only) */
export async function getCampaignVoiceOverview(filters: CampaignVoiceFilterParams = {}): Promise<CampaignVoiceOverviewStats> {
    const allCalls = await fetchSarvamCallsWithAttribution(filters);
    const filtered = filterCampaignVoiceCalls(allCalls, filters);
    return computeOverviewStats(filtered);
}

function sortCampaignVoiceCalls(calls: CampaignVoiceCall[], sortBy: CampaignVoiceFilterParams['sort'] = 'newest'): CampaignVoiceCall[] {
    return [...calls].sort((a, b) => {
        if (sortBy === 'oldest') {
            return parseSafeTimestamp(a.callDate) - parseSafeTimestamp(b.callDate);
        }
        if (sortBy === 'longest') {
            return (b.durationSeconds - a.durationSeconds) || (parseSafeTimestamp(b.callDate) - parseSafeTimestamp(a.callDate));
        }
        if (sortBy === 'shortest') {
            return (a.durationSeconds - b.durationSeconds) || (parseSafeTimestamp(b.callDate) - parseSafeTimestamp(a.callDate));
        }
        if (sortBy === 'highest_cost') {
            return ((b.costUsd ?? -1) - (a.costUsd ?? -1)) || (parseSafeTimestamp(b.callDate) - parseSafeTimestamp(a.callDate));
        }
        return parseSafeTimestamp(b.callDate) - parseSafeTimestamp(a.callDate);
    });
}

export interface CampaignVoiceExportRow {
    call: CampaignVoiceCall;
    lead: Record<string, any> | null;
}

// Only the contact columns an export needs (never raw_data / custom_fields blobs).
const EXPORT_LEAD_COLUMNS =
    'id, full_name, first_name, last_name, designation, company_name, company_website, industry, email, personal_email, mobile_number, mobile_number_2, company_phone, linkedin_url, city, state, country, timezone, source_name, campaign_key, assigned_lead';

/** Returns every call matching the filters (no pagination), each paired with its lead's
 *  contact details. Lead details are fetched ONLY for the leads of the filtered calls,
 *  never the whole outreach_leads table. */
export async function getCampaignVoiceExportRows(filters: CampaignVoiceFilterParams = {}): Promise<CampaignVoiceExportRow[]> {
    const allCalls = await fetchSarvamCallsWithAttribution(filters);
    const filtered = sortCampaignVoiceCalls(filterCampaignVoiceCalls(allCalls, filters), filters.sort || 'newest');
    if (filtered.length === 0) return [];

    const leadIds = Array.from(new Set(filtered.map(c => c.leadId).filter((id): id is string => !!id)));
    const leadById = new Map<string, Record<string, any>>();
    const CHUNK = 100;
    for (let i = 0; i < leadIds.length; i += CHUNK) {
        const { data, error } = await supabaseAdmin
            .from('outreach_leads')
            .select(EXPORT_LEAD_COLUMNS)
            .in('id', leadIds.slice(i, i + CHUNK));
        if (error) {
            console.error('[campaign-voice] export lead lookup error:', error.message || JSON.stringify(error));
            throw new Error(error.message || 'Failed to fetch lead details for export');
        }
        (data || []).forEach((l: any) => leadById.set(l.id, l));
    }

    return filtered.map(call => ({ call, lead: call.leadId ? leadById.get(call.leadId) ?? null : null }));
}

/** Fetches paginated campaign voice call logs (sarvam only) */
export async function getCampaignVoiceCallLogs(filters: CampaignVoiceFilterParams = {}) {
    const allCalls = await fetchSarvamCallsWithAttribution(filters);
    const filtered = filterCampaignVoiceCalls(allCalls, filters);
    const sorted = sortCampaignVoiceCalls(filtered, filters.sort || 'newest');

    const page = filters.page ?? 1;
    const pageSize = filters.pageSize ?? 15;
    const totalCount = sorted.length;
    const startIndex = (page - 1) * pageSize;
    const paginated = sorted.slice(startIndex, startIndex + pageSize);

    return {
        data: paginated,
        totalCount,
        page,
        pageSize,
        totalPages: Math.ceil(totalCount / pageSize) || 1,
    };
}

/** Fetches Analytics data for Campaign Voice (sarvam only) */
export async function getCampaignVoiceAnalytics(filters: CampaignVoiceFilterParams = {}) {
    const allCalls = await fetchSarvamCallsWithAttribution(filters);
    const filtered = filterCampaignVoiceCalls(allCalls, filters);
    const overview = computeOverviewStats(filtered);

    const sentimentDistribution = [
        { name: 'Positive', count: overview.positiveSentimentCalls, color: 'text-emerald-600 bg-emerald-50' },
        { name: 'Neutral', count: overview.neutralSentimentCalls, color: 'text-slate-600 bg-slate-50' },
        { name: 'Negative', count: overview.negativeSentimentCalls, color: 'text-rose-600 bg-rose-50' },
    ];

    const outcomeMap: Record<string, number> = {};
    filtered.forEach(c => {
        const s = c.status || 'Completed';
        outcomeMap[s] = (outcomeMap[s] || 0) + 1;
    });

    const outcomes = Object.entries(outcomeMap).map(([status, count]) => ({
        status,
        count,
    })).sort((a, b) => b.count - a.count);

    return {
        overview,
        sentimentDistribution,
        outcomes,
        campaigns: overview.campaignBreakdown,
        callNumberBreakdown: overview.callNumberBreakdown,
        dailyVolume: overview.dailyVolume,
        hourlyDistribution: overview.hourlyDistribution,
    };
}
