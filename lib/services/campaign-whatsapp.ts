import { supabaseAdmin } from '@/lib/supabase';
import { swrCache } from '@/lib/swr-cache';
import { campaignColor, getCampaignAliasMap, resolveCampaignAliasFromMap, type CampaignColor } from '@/lib/services/campaigns';
import {
    getWhatsAppFailureCategory,
    getWhatsAppFailureSortRank,
    type WhatsAppFailureCategory,
} from '@/lib/whatsapp-failure';

export interface CampaignWaMessage {
    id?: string;
    step?: number;
    text?: string;
    sender?: string;
    status?: string | null;
    attempted_at?: string | null;
    timestamp?: string | null;
    rendered_text?: string;
    message_text?: string;
    direction?: 'inbound' | 'outbound' | string;
    metadata?: Record<string, any>;
    template_name?: string;
    recipient_phone?: string;
    error?: string | null;
    [key: string]: any;
}

export interface CampaignWaTimelineItem {
    id: string;
    type: 'bot' | 'user';
    label: string;
    content: string;
    date: string | null;
    status?: string | null;
    error?: string | null;
    step?: number;
    metadata?: Record<string, any>;
    isInitial?: boolean;
}

export interface CampaignWaLead {
    id: string;
    fullName: string;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    mobileNumber: string | null;
    companyName: string | null;
    city: string | null;
    country: string | null;
    campaignId: number | null;
    campaignKey: string | null;
    campaignName: string | null;
    campaignAlias?: string | null;
    campaignColor: CampaignColor;
    leadStatus: string | null;
    whatsappStatus: string | null;
    lastContactedAt: string | null;
    createdAt: string | null;
    updatedAt: string | null;
    outreachMessages: CampaignWaMessage[];
    conversation: CampaignWaMessage[];
    dispatchedOutreachInRange: CampaignWaMessage[];
    customerRepliesInRange: CampaignWaMessage[];
    messagesSentCount: number;
    repliesCount: number;
    hasReplied: boolean;
    isContacted: boolean;
    isFailed: boolean;
    failureReason: string | null;
    failureCategory: WhatsAppFailureCategory | null;
    isPf: boolean;
    isPositive: boolean;
    leadClassification?: string | null;
    timeline: CampaignWaTimelineItem[];
}

export interface CampaignWaOverviewStats {
    uniqueLeadsContacted: number;
    /** Unique people who wrote to us: outboundReplies + inboundReplies. */
    totalReplies: number;
    /** People who replied to our outreach. replyRate is based on this. */
    outboundReplies: number;
    /** People who messaged first and were never sent outreach. */
    inboundReplies: number;
    totalMessagesSent: number;
    /** Leads whose latest WhatsApp send failed (same definition as the Chat page's Failed Delivery). */
    failedLeads: number;
    pfLeads: number;
    positiveLeads: number;
    totalEnrolled: number;
    replyRate: number;
    uniqueRepliedLeads: number;
    campaignBreakdown: {
        campaignId: string;
        campaignName: string;
        campaignAlias?: string | null;
        campaignColor: CampaignColor;
        leadsContacted: number;
        totalReplies: number;
        inboundReplies: number;
        messagesSent: number;
        failedLeads: number;
        pfLeads: number;
        positiveLeads: number;
    }[];
    stepBreakdown: {
        step: number;
        sentCount: number;
    }[];
}

/** Parses raw JSONB array/string safely */
export function parseJsonbArray<T>(val: any): T[] {
    if (!val) return [];
    if (typeof val === 'string') {
        try {
            const parsed = JSON.parse(val);
            return Array.isArray(parsed) ? parsed : [];
        } catch {
            return [];
        }
    }
    return Array.isArray(val) ? val : [];
}

/** Checks whether a message object is an empty placeholder like {} */
function isValidWaMessageObject(msg: any): msg is CampaignWaMessage {
    if (!msg || typeof msg !== 'object') return false;
    return Boolean(
        msg.direction ||
        msg.message_text ||
        msg.text ||
        msg.rendered_text ||
        msg.message ||
        msg.sender ||
        msg.role
    );
}

/** Checks whether a message from whatsapp_conversation is an outgoing AI bot / ScalePods message */
export function isBotReply(msg: CampaignWaMessage): boolean {
    if (!isValidWaMessageObject(msg)) return false;
    const dir = String(msg.direction || '').toLowerCase().trim();
    if (dir === 'outbound' || dir === 'outgoing') return true;
    const role = String(msg.role || '').toLowerCase().trim();
    if (role === 'bot' || role === 'assistant') return true;

    const sender = String(msg.sender || '').toLowerCase().trim();
    if (sender === '917738558481' || sender.includes('scalepods') || sender === 'bot') {
        return true;
    }
    return false;
}

/** Checks whether a message from whatsapp_conversation is an incoming customer reply */
export function isCustomerReply(msg: CampaignWaMessage): boolean {
    if (!isValidWaMessageObject(msg)) return false;
    const dir = String(msg.direction || '').toLowerCase().trim();
    if (dir === 'inbound' || dir === 'incoming') return true;
    const role = String(msg.role || '').toLowerCase().trim();
    if (role === 'user') return true;

    // Explicit outbound or bot role is never a customer reply
    if (isBotReply(msg)) {
        return false;
    }

    // Sender check: if sender is not ScalePods and not bot system
    const sender = String(msg.sender || '').toLowerCase().trim();
    if (sender) {
        return true;
    }
    return false;
}

/** Determines if an outbound bot message was genuinely dispatched (excludes BLOCKED, FAILED, SIMULATED_SEND, errors) */
export function isDispatchedOutreach(msg: CampaignWaMessage): boolean {
    if (!msg) return false;
    if (msg.error) return false;

    const status = String(msg.status || '').toUpperCase().trim();
    if (!status) return false;

    // Exclude invalid, blocked, simulated, failed or queued statuses
    const excludedStatuses = ['BLOCKED', 'FAILED', 'SIMULATED_SEND', 'QUEUED', 'PENDING', 'CANCELLED'];
    if (excludedStatuses.includes(status)) {
        return false;
    }

    // Genuine dispatched statuses
    if (
        status === 'SENT' ||
        status === 'DELIVERED' ||
        status === 'READ' ||
        status === 'REPLIED' ||
        status.includes('DELIVER') ||
        status.includes('SENT')
    ) {
        return true;
    }

    return false;
}

/** Meta reports delivery failures (131026, 131049, ...) on the whatsapp_conversation
 *  entry, while the matching whatsapp_outreach_message entry can stay 'SENT'.
 *  Copies the failure onto the outreach entry so it isn't counted as sent. */
function applyDeliveryFailures(outreach: CampaignWaMessage[], conversation: CampaignWaMessage[]): CampaignWaMessage[] {
    const failed = new Map<string, string>();
    conversation.forEach(m => {
        if (m?.id && String(m.status || '').toUpperCase() === 'FAILED') {
            failed.set(String(m.id), String(m.error || 'Delivery failed'));
        }
    });
    return outreach.map(m => {
        const error = failed.get(String(m?.message_id || m?.provider_message_id || m?.id));
        return error ? { ...m, status: 'FAILED', error: m.error || error } : m;
    });
}

/** Determines if a lead was genuinely contacted (has at least 1 dispatched outbound message or active non-failed WhatsApp status).
 *  `allowStatusFallback` is disabled whenever a date range is active, since
 *  whatsapp_status reflects the lead's latest lifetime status, not whether
 *  anything happened inside the selected window. */
export function isGenuinelyContacted(lead: {
    messagesSentCount: number;
    whatsappStatus?: string | null;
}, allowStatusFallback: boolean = true): boolean {
    if (lead.messagesSentCount > 0) return true;
    if (!allowStatusFallback) return false;

    if (lead.whatsappStatus) {
        const s = String(lead.whatsappStatus).toUpperCase().trim();
        const nonDispatched = ['FAILED', 'BLOCKED', 'SIMULATED_SEND', 'PENDING', 'CANCELLED', 'NONE'];
        if (s && !nonDispatched.includes(s)) {
            return true;
        }
    }
    return false;
}

/** Keeps only messages whose own timestamp (attempted_at / timestamp) falls
 *  inside [fromIso, toIso]. A lead can match the date filter via its
 *  last_contacted_at while still holding months of older conversation
 *  history in whatsapp_outreach_message / whatsapp_conversation — without
 *  this, "messages sent/replied in this range" would silently count that
 *  entire lifetime history instead of just what happened in the window. */
function filterMessagesByDateRange<T extends { attempted_at?: string | null; timestamp?: string | null }>(
    messages: T[],
    fromIso?: string,
    toIso?: string
): T[] {
    if (!fromIso && !toIso) return messages;
    const fromMs = fromIso ? parseSafeTimestamp(fromIso) : -Infinity;
    const toMs = toIso ? parseSafeTimestamp(toIso) : Infinity;
    return messages.filter(m => {
        const raw = m.attempted_at || m.timestamp;
        if (!raw) return false;
        const t = parseSafeTimestamp(raw);
        return t >= fromMs && t <= toMs;
    });
}

/** Resolves campaign details falling back to campaign_key when campaign_id is null */
export function resolveCampaignInfo(campaignId: number | null, campaignKey: string | null): {
    campaignId: number | null;
    campaignKey: string | null;
    campaignName: string;
    groupKey: string;
    color: CampaignColor;
} {
    let resolvedId = campaignId;
    if ((resolvedId === null || resolvedId === undefined) && campaignKey) {
        const match = campaignKey.match(/campaign_?(\d+)/i);
        if (match) resolvedId = Number(match[1]);
    }

    const groupKey = resolvedId !== null && resolvedId !== undefined ? String(resolvedId) : (campaignKey || 'unknown');
    const name = formatCampaignName(resolvedId, campaignKey);
    const color = campaignColor(resolvedId ?? groupKey);

    return { campaignId: resolvedId, campaignKey, campaignName: name, groupKey, color };
}

/** Determines if lead is PF (Product Fit / Questions / PF Status) */
export function isPfLead(lead: {
    lead_status?: string | null;
    whatsapp_conversation?: any[] | null;
    custom_fields?: any;
}): boolean {
    const status = String(lead.lead_status || '').toLowerCase().trim();
    if (status === 'pf' || status.includes('product_fit') || status === 'product-fit') return true;

    const conv = parseJsonbArray<CampaignWaMessage>(lead.whatsapp_conversation);
    for (const m of conv) {
        const cls = String(m.metadata?.classification || '').toUpperCase().trim();
        if (cls === 'PF' || cls === 'PRODUCT_FIT' || cls === 'PRODUCT_QUESTIONS') return true;
    }

    if (lead.custom_fields && (lead.custom_fields.pf || lead.custom_fields.is_pf)) return true;
    return false;
}

/** Determines if lead is Positive (Meeting Requested, Positive Interest, Booking, etc.) */
export function isPositiveLead(lead: {
    lead_status?: string | null;
    whatsapp_status?: string | null;
    whatsapp_conversation?: any[] | null;
    custom_fields?: any;
}): boolean {
    const status = String(lead.lead_status || '').toLowerCase().trim();
    if (status === 'positive' || status === 'meeting_requested' || status.includes('positive')) return true;

    const waStatus = String(lead.whatsapp_status || '').toUpperCase().trim();
    if (waStatus.includes('POSITIVE') || waStatus.includes('MEETING')) return true;

    const conv = parseJsonbArray<CampaignWaMessage>(lead.whatsapp_conversation);
    for (const m of conv) {
        const cls = String(m.metadata?.classification || '').toUpperCase().trim();
        if (
            cls.includes('POSITIVE') ||
            cls === 'BOOKING_CONFIRMED' ||
            cls === 'APPOINTMENT_REQUEST' ||
            cls === 'SLOT_OFFERED'
        ) {
            return true;
        }
    }

    if (lead.custom_fields && (lead.custom_fields.positive || lead.custom_fields.is_positive)) return true;
    return false;
}

/** Resolves lead classification label */
export function getLeadClassification(lead: {
    lead_status?: string | null;
    whatsapp_status?: string | null;
    whatsapp_conversation?: any[] | null;
    whatsapp_outreach_message?: any[] | null;
}): string {
    const conv = parseJsonbArray<CampaignWaMessage>(lead.whatsapp_conversation);
    for (let i = conv.length - 1; i >= 0; i--) {
        const cls = conv[i]?.metadata?.classification;
        if (cls) return String(cls);
    }
    if (lead.lead_status && lead.lead_status !== 'new' && lead.lead_status !== 'contacted') {
        return lead.lead_status;
    }
    if (lead.whatsapp_status) {
        return lead.whatsapp_status;
    }
    const outreach = parseJsonbArray<CampaignWaMessage>(lead.whatsapp_outreach_message);
    if (outreach.length > 0) {
        const last = outreach[outreach.length - 1];
        if (last?.status) return String(last.status);
    }
    return 'NOT_CONTACTED';
}

/** Combines whatsapp_outreach_message (bot) and whatsapp_conversation (both inbound customer replies and outbound AI bot replies) into chronological timeline */
export function buildCampaignWaTimeline(
    outreachMessagesRaw: any,
    conversationRaw: any
): CampaignWaTimelineItem[] {
    const timeline: CampaignWaTimelineItem[] = [];
    const outreach = parseJsonbArray<CampaignWaMessage>(outreachMessagesRaw);
    const conversation = parseJsonbArray<CampaignWaMessage>(conversationRaw);

    const seenIds = new Set<string>();
    const seenContentTimeKeys = new Set<string>();

    // 1. Outgoing bot messages from whatsapp_outreach_message
    outreach.forEach((m, idx) => {
        if (!isValidWaMessageObject(m)) return;
        const errText = m.error ? String(m.error).trim() : null;
        const statusUpper = String(m.status || '').toUpperCase();
        const rawText = m.rendered_text || m.text || m.message_text || m.message || '';
        const contentText = rawText.trim() || (errText || statusUpper.includes('FAILED') ? '[Outbound WhatsApp message failed]' : '');
        if (!contentText) return;
        const date = m.attempted_at || m.timestamp || null;
        const stepNum = typeof m.step === 'number' ? m.step : idx + 1;
        const msgId = m.id || m.message_id || m.provider_message_id;
        if (msgId) seenIds.add(String(msgId).trim());
        seenContentTimeKeys.add(`${contentText}|${date || ''}`);

        timeline.push({
            id: msgId || `outreach-step-${stepNum}-${idx}`,
            type: 'bot',
            label: `Bot Outreach Step ${stepNum}`,
            content: contentText,
            date,
            status: m.status || 'SENT',
            error: errText,
            step: stepNum,
            metadata: m.metadata,
            isInitial: stepNum === 1 || idx === 0,
        });
    });

    // 2. Both incoming customer replies and outgoing AI bot replies from whatsapp_conversation
    conversation.forEach((m, idx) => {
        if (!isValidWaMessageObject(m)) return;
        const errText = m.error ? String(m.error).trim() : null;
        const statusUpper = String(m.status || '').toUpperCase();
        const rawText = m.message_text || m.text || m.rendered_text || m.message || '';
        const contentText = rawText.trim() || (errText || statusUpper.includes('FAILED') ? '[Outbound WhatsApp message failed]' : '');
        if (!contentText) return;
        const date = m.timestamp || m.attempted_at || null;
        const msgId = m.id || m.message_id || m.provider_message_id;

        if (msgId && seenIds.has(String(msgId).trim())) return;
        if (seenContentTimeKeys.has(`${contentText}|${date || ''}`)) return;
        if (msgId) seenIds.add(String(msgId).trim());

        const bot = isBotReply(m);
        const customer = !bot && isCustomerReply(m);
        if (!bot && !customer) return;

        timeline.push({
            id: msgId || `${bot ? 'bot' : 'reply'}-${idx}`,
            type: bot ? 'bot' : 'user',
            label: bot ? 'AI Bot Reply' : 'Customer Reply',
            content: contentText,
            date,
            status: m.status || (bot ? 'SENT' : null),
            error: errText,
            metadata: m.metadata,
            isInitial: false,
        });
    });

    // 3. Sort chronologically: earliest first (using parseSafeTimestamp so timestamps without 'Z' still parse as UTC)
    timeline.sort((a, b) => {
        const timeA = a.date ? parseSafeTimestamp(a.date) : 0;
        const timeB = b.date ? parseSafeTimestamp(b.date) : 0;
        if (timeA !== timeB) return timeA - timeB;
        // If timestamps match or are missing, ensure initial bot outreach is at the top
        if (a.isInitial && !b.isInitial) return -1;
        if (!a.isInitial && b.isInitial) return 1;
        if (a.type === 'bot' && b.type === 'user') return -1;
        if (a.type === 'user' && b.type === 'bot') return 1;
        return 0;
    });

    return timeline;
}

/** Formats campaign name cleanly */
export function formatCampaignName(campaignId: number | null, campaignKey: string | null): string {
    if (campaignKey) {
        return campaignKey.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    }
    if (campaignId) {
        return `Campaign ${campaignId}`;
    }
    return 'General Campaign';
}

/** Normalizes a row from outreach_leads into CampaignWaLead. When `dateRange`
 *  is given, messagesSentCount/repliesCount (and hence isContacted/hasReplied)
 *  are scoped to messages whose own timestamp falls inside that window —
 *  not just leads whose last_contacted_at happens to fall inside it — so a
 *  lead with months of chat history doesn't inflate a 7-day count. */
export function normalizeCampaignWaLead(row: any, dateRange?: { fromIso?: string; toIso?: string }): CampaignWaLead {
    const rawConversation = parseJsonbArray<CampaignWaMessage>(row.whatsapp_conversation);
    const rawOutreach = applyDeliveryFailures(
        parseJsonbArray<CampaignWaMessage>(row.whatsapp_outreach_message),
        rawConversation
    );
    const hasDateRange = !!(dateRange?.fromIso || dateRange?.toIso);

    // 1. Genuine dispatched messages count (excludes BLOCKED, FAILED, SIMULATED_SEND, errors),
    // scoped to the selected date range if one is active.
    const dispatchedOutreachAll = rawOutreach.filter(isDispatchedOutreach);
    const dispatchedOutreachInRange = filterMessagesByDateRange(dispatchedOutreachAll, dateRange?.fromIso, dateRange?.toIso);
    const messagesSentCount = dispatchedOutreachInRange.length;

    // 2. Deduplicate conversation entries using message IDs (id, message_id or provider_message_id), skipping empty {} objects
    const seenMsgIds = new Set<string>();
    const dedupedConversation: CampaignWaMessage[] = [];
    rawConversation.forEach(m => {
        if (!isValidWaMessageObject(m)) return;
        const msgId = m.id || m.message_id || m.provider_message_id;
        if (msgId) {
            const normId = String(msgId).trim();
            if (seenMsgIds.has(normId)) return;
            seenMsgIds.add(normId);
        }
        // Legitimate messages without an ID are preserved
        dedupedConversation.push(m);
    });

    const customerRepliesAll = dedupedConversation.filter(isCustomerReply);
    const customerRepliesInRange = filterMessagesByDateRange(customerRepliesAll, dateRange?.fromIso, dateRange?.toIso);
    const repliesCount = customerRepliesInRange.length;
    const hasReplied = repliesCount > 0 || (!hasDateRange && String(row.whatsapp_status || '').toUpperCase() === 'REPLIED');

    // Derive whatsappStatus: use row.whatsapp_status if present, otherwise derive from latest outreach attempt
    let derivedStatus: string | null = row.whatsapp_status ? String(row.whatsapp_status).trim() : null;
    if (!derivedStatus && rawOutreach.length > 0) {
        const latestAttempt = rawOutreach[rawOutreach.length - 1];
        if (latestAttempt?.status) {
            derivedStatus = String(latestAttempt.status).trim();
        } else if (latestAttempt?.error) {
            derivedStatus = 'FAILED';
        }
    }

    // Nothing got through and the latest attempt failed: don't keep showing 'SENT'.
    if (dispatchedOutreachAll.length === 0 && customerRepliesAll.length === 0
        && String(rawOutreach[rawOutreach.length - 1]?.status || '').toUpperCase() === 'FAILED') {
        derivedStatus = 'FAILED';
    }

    // 3. Lead Contacted Status (at least 1 outbound message dispatched in-range, or — only
    // when there's no date filter — an active non-failed lifetime status).
    const isContacted = isGenuinelyContacted({
        messagesSentCount,
        whatsappStatus: derivedStatus,
    }, !hasDateRange);

    // 4. Chronological timeline
    const timeline = buildCampaignWaTimeline(rawOutreach, dedupedConversation);

    // 5. Resolve failure status & latest error string from JSONB items
    const isFailed = String(derivedStatus || '').toUpperCase().includes('FAILED');
    let failureReason: string | null = null;
    for (let i = timeline.length - 1; i >= 0; i--) {
        const item = timeline[i];
        if (item.type === 'bot' && item.error && item.error.trim()) {
            failureReason = item.error.trim();
            break;
        }
    }
    if (!failureReason) {
        const allItems = [...dedupedConversation, ...rawOutreach];
        for (let i = allItems.length - 1; i >= 0; i--) {
            const errVal = allItems[i]?.error;
            if (errVal && String(errVal).trim()) {
                failureReason = String(errVal).trim();
                break;
            }
        }
    }
    const failureCategory: WhatsAppFailureCategory | null = isFailed
        ? getWhatsAppFailureCategory(failureReason)
        : null;

    // Best last contacted date
    let lastContacted = row.last_contacted_at || null;
    if (!lastContacted && timeline.length > 0) {
        lastContacted = timeline[timeline.length - 1].date;
    }

    const rawCampaignId = row.campaign_id !== undefined && row.campaign_id !== null ? Number(row.campaign_id) : null;
    const { campaignId, campaignKey, campaignName, color } = resolveCampaignInfo(rawCampaignId, row.campaign_key || null);

    return {
        id: row.id,
        fullName: row.full_name || [row.first_name, row.last_name].filter(Boolean).join(' ') || 'Unknown Lead',
        firstName: row.first_name || null,
        lastName: row.last_name || null,
        email: row.email || null,
        mobileNumber: row.mobile_number || null,
        companyName: row.company_name || null,
        city: row.city || null,
        country: row.country || null,
        campaignId,
        campaignKey,
        campaignName,
        campaignColor: color,
        leadStatus: row.lead_status || null,
        whatsappStatus: derivedStatus,
        lastContactedAt: lastContacted,
        createdAt: row.created_at || null,
        updatedAt: row.updated_at || null,
        outreachMessages: rawOutreach,
        conversation: dedupedConversation,
        dispatchedOutreachInRange,
        customerRepliesInRange,
        messagesSentCount,
        repliesCount,
        hasReplied,
        isContacted,
        isFailed,
        failureReason,
        failureCategory,
        isPf: isPfLead(row),
        isPositive: isPositiveLead(row),
        leadClassification: getLeadClassification({
            ...row,
            whatsapp_status: derivedStatus,
            whatsapp_outreach_message: rawOutreach,
        }),
        timeline,
    };
}

export interface CampaignWaFilterParams {
    campaignIds?: string[];
    search?: string;
    from?: string;
    to?: string;
    replyStatus?: string; // 'replied' | 'not_replied' | 'all'
    leadStatus?: string;  // 'pf' | 'positive' | 'all'
    failureCategory?: string; // 'all' | 'failed_all' | 'healthy_ecosystem' | 'undeliverable' | 'parameter_error' | 'other'
    sortBy?: string; // 'recent' | 'status_failure'
    page?: number;
    pageSize?: number;
}

/** Safe timestamp parser that handles ISO strings, dates without timezone, and common date formats */
export function parseSafeTimestamp(val: any, isEndOfDay: boolean = false): number {
    if (!val) return 0;
    if (typeof val === 'number') return val;
    let str = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
        str = str + (isEndOfDay ? 'T23:59:59.999Z' : 'T00:00:00.000Z');
    } else if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(str)) {
        str = str.replace(' ', 'T') + 'Z';
    }
    const d = new Date(str);
    if (isEndOfDay) {
        d.setUTCHours(23, 59, 59, 999);
    }
    const t = d.getTime();
    if (!isNaN(t)) return t;
    const str2 = str.replace(' ', 'T');
    const d2 = new Date(str2);
    if (isEndOfDay) {
        d2.setUTCHours(23, 59, 59, 999);
    }
    const t2 = d2.getTime();
    return isNaN(t2) ? 0 : t2;
}

const WA_LEAD_COLUMNS = `
    id, full_name, first_name, last_name, email, mobile_number, company_name, city, country,
    campaign_id, campaign_key, assigned_lead, lead_status, whatsapp_status, whatsapp_outreach_message,
    whatsapp_conversation, last_contacted_at, created_at, updated_at, custom_fields
`;

/** Fetches whatsapp-active leads from outreach_leads, pushing the date range down
 *  to Postgres whenever one is active (the normal case, since the campaigns module
 *  defaults to a 7-day range) instead of pulling every whatsapp-active lead ever
 *  recorded on every request. */
function fetchWaLeadsNormalized(filters: Pick<CampaignWaFilterParams, 'from' | 'to'>): Promise<CampaignWaLead[]> {
    return swrCache(`wa-leads:${filters.from}|${filters.to}`, () => loadWaLeadsNormalized(filters));
}

async function loadWaLeadsNormalized(filters: Pick<CampaignWaFilterParams, 'from' | 'to'>): Promise<CampaignWaLead[]> {
    const buildQuery = () => {
    let query = supabaseAdmin
        .from('outreach_leads')
        .select(WA_LEAD_COLUMNS)
        .or('whatsapp_status.not.is.null,whatsapp_outreach_message.neq.[],whatsapp_conversation.neq.[]');

    // No date filter here on purpose. last_contacted_at only holds the LATEST contact, so
    // filtering on it dropped any lead whose in-range activity (e.g. a failed send) was
    // followed by a later contact — past date ranges under-counted leads and failures.
    // The date scoping happens below, on each message's own timestamp.
    return query.order('last_contacted_at', { ascending: false, nullsFirst: false }).order('id', { ascending: true });
    };

    // Supabase caps a response at 1000 rows, so page through the results.
    const fetchAll = async () => {
        const data: any[] = [];
        for (let offset = 0; offset < 20000; offset += 1000) {
            const res = await buildQuery().range(offset, offset + 999);
            if (res.error) return { data, error: res.error };
            data.push(...(res.data || []));
            if ((res.data || []).length < 1000) break;
        }
        return { data, error: null };
    };

    const [{ data: leads, error }, aliasMap] = await Promise.all([fetchAll(), getCampaignAliasMap()]);
    if (error) {
        console.error('[campaign-whatsapp] fetchWaLeadsNormalized Supabase query error:', {
            message: error.message,
            code: error.code,
            details: error.details,
            hint: error.hint,
        });
        throw new Error(error.message || error.details || 'Failed to query outreach_leads for WhatsApp');
    }

    const dateRange = (filters.from || filters.to) ? { fromIso: filters.from, toIso: filters.to } : undefined;
    const fromMs = filters.from ? parseSafeTimestamp(filters.from) : -Infinity;
    const toMs = filters.to ? parseSafeTimestamp(filters.to) : Infinity;
    const inRange = (raw: unknown) => {
        if (!raw) return false;
        const t = parseSafeTimestamp(raw);
        return t >= fromMs && t <= toMs;
    };
    const normalized: CampaignWaLead[] = [];
    for (const row of leads || []) {
        const item = normalizeCampaignWaLead(row, dateRange);
        if (dateRange) {
            // A lead belongs to the range when any of its own messages (sent, failed or
            // replied) falls inside it; leads with no message timestamps fall back to
            // last_contacted_at / created_at, as before.
            const hasActivity = item.timeline.some(m => inRange(m.date));
            const fallback = item.timeline.length === 0 &&
                (row.last_contacted_at ? inRange(row.last_contacted_at) : inRange(row.created_at));
            const statusTouch = inRange(row.last_contacted_at);
            if (!hasActivity && !fallback && !statusTouch) continue;
        }
        item.campaignAlias = resolveCampaignAliasFromMap(item.campaignId, item.campaignKey, aliasMap, row.assigned_lead);
        normalized.push(item);
    }

    await enrichLeadsWithWhatsappFailureLogs(normalized);
    return normalized;
}

/** Backfills error_details from public.outreach_whatsapp_logs for failed leads
 *  or failed timeline items whose JSONB payload omitted item.error. */
async function enrichLeadsWithWhatsappFailureLogs(leads: CampaignWaLead[]): Promise<void> {
    const targetLeads = leads.filter(l =>
        l.isFailed || l.timeline.some(m => String(m.status || '').toUpperCase().includes('FAILED') && !m.error)
    );
    if (targetLeads.length === 0) return;

    const leadIds = Array.from(new Set(targetLeads.map(l => l.id).filter(Boolean)));
    const logsByLead = new Map<string, { error_details: string; sequence_step: number | null; attempted_at: string | null }[]>();

    // Chunk .in() queries cleanly to avoid overly long URLs
    const CHUNK = 200;
    for (let i = 0; i < leadIds.length; i += CHUNK) {
        const slice = leadIds.slice(i, i + CHUNK);
        const { data: logs, error } = await supabaseAdmin
            .from('outreach_whatsapp_logs')
            .select('lead_id, sequence_step, error_details, attempted_at, send_status')
            .in('lead_id', slice)
            .ilike('send_status', 'failed')
            .not('error_details', 'is', null)
            .order('attempted_at', { ascending: false });

        if (error) {
            console.error('[campaign-whatsapp] outreach_whatsapp_logs enrichment warning:', error.message);
            continue;
        }
        for (const row of logs || []) {
            const errDetail = row.error_details ? String(row.error_details).trim() : '';
            if (!errDetail || !row.lead_id) continue;
            const arr = logsByLead.get(row.lead_id) || [];
            arr.push({
                error_details: errDetail,
                sequence_step: row.sequence_step ?? null,
                attempted_at: row.attempted_at ?? null,
            });
            logsByLead.set(row.lead_id, arr);
        }
    }

    for (const lead of targetLeads) {
        const logs = logsByLead.get(lead.id);
        if (!logs || logs.length === 0) continue;

        if (!lead.failureReason) {
            lead.failureReason = logs[0].error_details;
            if (lead.isFailed) {
                lead.failureCategory = getWhatsAppFailureCategory(lead.failureReason);
            }
        }

        // Fill missing error text on failed timeline bubbles
        for (const msg of lead.timeline) {
            const isMsgFailed = String(msg.status || '').toUpperCase().includes('FAILED');
            if (isMsgFailed && !msg.error) {
                const stepMatch = msg.step ? logs.find(l => l.sequence_step === msg.step) : null;
                msg.error = (stepMatch || logs[0]).error_details;
            }
        }
    }
}

/** Applies campaign (and, for the leads list, search/reply/PF/positive) filters
 *  in-memory on an already date-scoped, already-fetched lead list. */
function filterWaLeads(leads: CampaignWaLead[], filters: CampaignWaFilterParams): CampaignWaLead[] {
    return leads.filter(l => {
        if (filters.campaignIds && filters.campaignIds.length > 0) {
            const cId = l.campaignId !== null && l.campaignId !== undefined ? String(l.campaignId) : 'unknown';
            const cKey = (l.campaignKey || '').toLowerCase();
            const matches = filters.campaignIds.some(fId => {
                const f = fId.trim().toLowerCase();
                return f === cId.toLowerCase() || f === cKey || (f === 'unknown' && (l.campaignId === null || l.campaignId === undefined));
            });
            if (!matches) return false;
        }
        return true;
    });
}

/** Pure aggregation step — never re-fetches, so getCampaignWaAnalytics can
 *  reuse one already-fetched, already-filtered lead list for both the
 *  overview stats and the daily trend instead of hitting Postgres twice. */
function computeWaOverviewStats(filtered: CampaignWaLead[]): CampaignWaOverviewStats {
    let uniqueLeadsContacted = 0;
    let totalReplies = 0;
    let totalMessagesSent = 0;
    let pfLeads = 0;
    let positiveLeads = 0;
    let inboundReplies = 0;
    let failedLeads = 0;

    const campaignMap: Record<string, {
        campaignId: string;
        campaignName: string;
        campaignAlias?: string | null;
        campaignColor: CampaignColor;
        leadsContacted: number;
        totalReplies: number;
        inboundReplies: number;
        messagesSent: number;
        failedLeads: number;
        pfLeads: number;
        positiveLeads: number;
    }> = {};

    const stepMap: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };

    filtered.forEach(lead => {
        const isContacted = lead.isContacted;
        if (isContacted) uniqueLeadsContacted++;

        totalMessagesSent += lead.messagesSentCount;
        // Replies are counted as people, not individual messages.
        const replied = lead.hasReplied ? 1 : 0;
        const inbound = lead.outreachMessages.length === 0 ? replied : 0;
        totalReplies += replied;
        inboundReplies += inbound;

        if (lead.isPf) pfLeads++;
        if (lead.isPositive) positiveLeads++;

        lead.dispatchedOutreachInRange.forEach(m => {
            const step = typeof m.step === 'number' && m.step >= 1 && m.step <= 6 ? m.step : 1;
            stepMap[step] = (stepMap[step] || 0) + 1;
        });

        const cKey = lead.campaignId !== null && lead.campaignId !== undefined 
            ? String(lead.campaignId) 
            : (lead.campaignKey || 'unknown');

        if (!campaignMap[cKey]) {
            campaignMap[cKey] = {
                campaignId: cKey,
                campaignName: lead.campaignName || 'General Campaign',
                campaignAlias: lead.campaignAlias ?? null,
                campaignColor: lead.campaignColor,
                leadsContacted: 0,
                totalReplies: 0,
                inboundReplies: 0,
                messagesSent: 0,
                failedLeads: 0,
                pfLeads: 0,
                positiveLeads: 0,
            };
        } else if (!campaignMap[cKey].campaignAlias && lead.campaignAlias) {
            campaignMap[cKey].campaignAlias = lead.campaignAlias;
        }
        if (isContacted) campaignMap[cKey].leadsContacted++;
        campaignMap[cKey].totalReplies += replied;
        campaignMap[cKey].inboundReplies += inbound;
        campaignMap[cKey].messagesSent += lead.messagesSentCount;
        if (lead.isFailed) {
            campaignMap[cKey].failedLeads++;
            failedLeads++;
        }
        if (lead.isPf) campaignMap[cKey].pfLeads++;
        if (lead.isPositive) campaignMap[cKey].positiveLeads++;
    });

    const outboundReplies = totalReplies - inboundReplies;
    const replyRate = uniqueLeadsContacted > 0
        ? Math.round((outboundReplies / uniqueLeadsContacted) * 1000) / 10
        : 0;

    return {
        uniqueLeadsContacted,
        totalReplies,
        totalMessagesSent,
        failedLeads,
        pfLeads,
        positiveLeads,
        totalEnrolled: filtered.length,
        replyRate,
        outboundReplies,
        inboundReplies,
        uniqueRepliedLeads: outboundReplies,
        campaignBreakdown: Object.values(campaignMap),
        stepBreakdown: Object.entries(stepMap).map(([step, count]) => ({
            step: Number(step),
            sentCount: count,
        })),
    };
}

/** Fetches Overview statistics from public.outreach_leads */
export async function getCampaignWaOverview(filters: CampaignWaFilterParams = {}): Promise<CampaignWaOverviewStats> {
    const normalized = await fetchWaLeadsNormalized(filters);
    const filtered = filterWaLeads(normalized, filters);
    return computeWaOverviewStats(filtered);
}

/** Fetches paginated leads list from public.outreach_leads */
export async function getCampaignWaLeads(filters: CampaignWaFilterParams = {}) {
    const page = filters.page ?? 1;
    const pageSize = filters.pageSize ?? 15;

    const normalized = await fetchWaLeadsNormalized(filters);
    let leads = filterWaLeads(normalized, filters);

    // Totals for the whole date + campaign scope (before search / reply / failure
    // filters and before pagination), so pages that show headline cards never
    // derive them from a truncated slice and always agree with the Overview page.
    const summary = {
        totalLeads: leads.length,
        contactedLeads: 0,
        messagesSent: 0,
        repliedLeads: 0,
        failedLeads: 0,
        failedBreakdown: { healthy_ecosystem: 0, undeliverable: 0, parameter_error: 0, other: 0 },
    };
    for (const l of leads) {
        if (l.isContacted) summary.contactedLeads++;
        summary.messagesSent += l.messagesSentCount;
        if (l.hasReplied) summary.repliedLeads++;
        if (l.isFailed) {
            summary.failedLeads++;
            summary.failedBreakdown[l.failureCategory || 'other']++;
        }
    }

    // Apply search filter
    if (filters.search && filters.search.trim()) {
        const q = filters.search.trim().toLowerCase();
        leads = leads.filter(l =>
            l.fullName.toLowerCase().includes(q) ||
            (l.mobileNumber && l.mobileNumber.toLowerCase().includes(q)) ||
            (l.companyName && l.companyName.toLowerCase().includes(q)) ||
            (l.email && l.email.toLowerCase().includes(q))
        );
    }

    // Apply reply status filter
    if (filters.replyStatus === 'replied') {
        leads = leads.filter(l => l.hasReplied);
    } else if (filters.replyStatus === 'not_replied') {
        leads = leads.filter(l => !l.hasReplied);
    }

    // Apply PF / Positive filter
    if (filters.leadStatus === 'pf') {
        leads = leads.filter(l => l.isPf);
    } else if (filters.leadStatus === 'positive') {
        leads = leads.filter(l => l.isPositive);
    }

    // Compute failed breakdown before applying failureCategory filter
    const failedSummary = {
        totalFailed: 0,
        healthy_ecosystem: 0,
        undeliverable: 0,
        parameter_error: 0,
        other: 0,
    };
    for (const l of leads) {
        if (l.isFailed) {
            failedSummary.totalFailed++;
            const cat = l.failureCategory || 'other';
            failedSummary[cat]++;
        }
    }

    // Apply failure category filter
    if (filters.failureCategory && filters.failureCategory !== 'all') {
        if (filters.failureCategory === 'failed_all') {
            leads = leads.filter(l => l.isFailed);
        } else {
            leads = leads.filter(l => l.isFailed && l.failureCategory === filters.failureCategory);
        }
    }

    // Sort
    if (filters.sortBy === 'status_failure') {
        const statusOrder = (l: CampaignWaLead) => {
            if (l.isFailed) return 0;
            if (l.hasReplied) return 3;
            return 2;
        };
        leads.sort((a, b) => {
            const sa = statusOrder(a);
            const sb = statusOrder(b);
            if (sa !== sb) return sa - sb;
            if (a.isFailed && b.isFailed) {
                const fa = getWhatsAppFailureSortRank(a.failureCategory);
                const fb = getWhatsAppFailureSortRank(b.failureCategory);
                if (fa !== fb) return fa - fb;
            }
            const timeA = a.lastContactedAt ? parseSafeTimestamp(a.lastContactedAt) : 0;
            const timeB = b.lastContactedAt ? parseSafeTimestamp(b.lastContactedAt) : 0;
            return timeB - timeA;
        });
    } else {
        // Sort by lastContactedAt descending
        leads.sort((a, b) => {
            const timeA = a.lastContactedAt ? parseSafeTimestamp(a.lastContactedAt) : 0;
            const timeB = b.lastContactedAt ? parseSafeTimestamp(b.lastContactedAt) : 0;
            return timeB - timeA;
        });
    }

    const totalCount = leads.length;
    const startIndex = (page - 1) * pageSize;
    const paginated = leads.slice(startIndex, startIndex + pageSize);

    return {
        data: paginated,
        totalCount,
        page,
        pageSize,
        totalPages: Math.ceil(totalCount / pageSize) || 1,
        failedSummary,
        summary,
    };
}

/** Fetches a single lead detail with conversation */
export async function getCampaignWaLeadDetail(leadId: string): Promise<CampaignWaLead | null> {
    const [{ data, error }, aliasMap] = await Promise.all([
        supabaseAdmin
            .from('outreach_leads')
            .select('*')
            .eq('id', leadId)
            .single(),
        getCampaignAliasMap(),
    ]);

    if (error || !data) {
        return null;
    }

    const normalized = normalizeCampaignWaLead(data);
    normalized.campaignAlias = resolveCampaignAliasFromMap(normalized.campaignId, normalized.campaignKey, aliasMap, data.assigned_lead);
    await enrichLeadsWithWhatsappFailureLogs([normalized]);
    return normalized;
}

/** Targeted lookup for a single WhatsApp lead by trailing phone digits */
export async function getCampaignWaLeadDetailByPhone(phone: string): Promise<CampaignWaLead | null> {
    const digits = String(phone || '').replace(/\D/g, '').slice(-10);
    if (digits.length < 7) return null;

    const [{ data, error }, aliasMap] = await Promise.all([
        supabaseAdmin
            .from('outreach_leads')
            .select(WA_LEAD_COLUMNS)
            .or(`mobile_number.ilike.%${digits},mobile_number_2.ilike.%${digits},company_phone.ilike.%${digits}`)
            .order('last_contacted_at', { ascending: false, nullsFirst: false })
            .limit(1)
            .maybeSingle(),
        getCampaignAliasMap(),
    ]);

    if (error || !data) {
        return null;
    }

    const normalized = normalizeCampaignWaLead(data);
    normalized.campaignAlias = resolveCampaignAliasFromMap(normalized.campaignId, normalized.campaignKey, aliasMap, data.assigned_lead);
    await enrichLeadsWithWhatsappFailureLogs([normalized]);
    return normalized;
}

/** Fetches Analytics metrics & trend data — reuses a single fetch+filter pass
 *  for both the overview stats and the daily trend. */
export async function getCampaignWaAnalytics(filters: CampaignWaFilterParams = {}) {
    const normalized = await fetchWaLeadsNormalized(filters);
    const leads = filterWaLeads(normalized, filters);
    const overview = computeWaOverviewStats(leads);

    // Daily activity trends — built from the already date-scoped
    // dispatchedOutreachInRange/customerRepliesInRange lists, not the full
    // lifetime timeline, so the trend never shows activity outside the
    // selected date range.
    const dailyMap: Record<string, { date: string; sent: number; replies: number }> = {};

    const bumpDaily = (rawDate: string | null | undefined, field: 'sent' | 'replies') => {
        if (!rawDate) return;
        const d = new Date(rawDate);
        if (isNaN(d.getTime())) return;
        const dateKey = d.toLocaleDateString([], { month: 'short', day: 'numeric' });
        if (!dailyMap[dateKey]) {
            dailyMap[dateKey] = { date: dateKey, sent: 0, replies: 0 };
        }
        dailyMap[dateKey][field] += 1;
    };

    leads.forEach(l => {
        l.dispatchedOutreachInRange.forEach(m => bumpDaily(m.attempted_at || m.timestamp, 'sent'));
        // One per person (their first reply in range), matching totalReplies.
        const first = l.customerRepliesInRange[0];
        if (first) bumpDaily(first.timestamp || first.attempted_at, 'replies');
    });

    const trendData = Object.values(dailyMap).slice(-14);

    return {
        overview,
        trendData,
        campaigns: overview.campaignBreakdown,
        stepBreakdown: overview.stepBreakdown,
    };
}

