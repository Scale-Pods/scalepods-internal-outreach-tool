import { NextRequest, NextResponse } from 'next/server';
import { resolveCampaignRangeFromParams } from '@/lib/campaign-date-range';
import { findOutreachLeadByEmail, getOutreachLeadDetail, getOutreachLeadsPage, type OutreachChannel } from '@/lib/services/campaigns';

const VALID_CHANNELS: OutreachChannel[] = ['email', 'whatsapp', 'voice'];

export async function GET(req: NextRequest) {
    try {
        const { searchParams } = new URL(req.url);

        if (searchParams.get('lookup') === 'true') {
            const leadId = searchParams.get('leadId')?.trim() || '';
            const email = searchParams.get('email')?.trim() || '';
            let lead = leadId ? await getOutreachLeadDetail(leadId).catch(() => null) : null;
            if (!lead && email) {
                lead = await findOutreachLeadByEmail(email);
            }
            return NextResponse.json({ data: lead });
        }

        const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1);
        const pageSize = Math.min(100, Math.max(1, parseInt(searchParams.get('pageSize') || '15', 10) || 15));
        const search = searchParams.get('search') || undefined;
        const campaignIds = searchParams.getAll('campaignId').filter(Boolean);
        const channelParam = searchParams.get('channel');
        const channel = VALID_CHANNELS.includes(channelParam as OutreachChannel) ? (channelParam as OutreachChannel) : undefined;
        const statusFilter = searchParams.getAll('status').filter(Boolean);
        const activeOnly = searchParams.get('activeOnly') === 'true';
        const enrichedOnly = searchParams.get('enrichedOnly') === 'true' || searchParams.get('is_enriched') === 'true';
        const replySentiment = searchParams.get('replySentiment') || searchParams.get('sentiment') || undefined;
        const sortByParam = searchParams.get('sortBy') || searchParams.get('sort') || undefined;
        const sortBy = (['last_contacted_desc', 'reply_sentiment_priority', 'reply_sentiment_asc', 'reply_sentiment_desc'] as const).includes(sortByParam as any)
            ? (sortByParam as 'last_contacted_desc' | 'reply_sentiment_priority' | 'reply_sentiment_asc' | 'reply_sentiment_desc')
            : undefined;
        const { from, to } = resolveCampaignRangeFromParams(searchParams);

        const result = await getOutreachLeadsPage({
            page,
            pageSize,
            search,
            campaignIds: campaignIds.length ? campaignIds : undefined,
            channel,
            statusFilter: statusFilter.length ? statusFilter : undefined,
            activeOnly,
            enrichedOnly,
            replySentiment,
            sortBy,
            from,
            to,
        });

        return NextResponse.json(result);
    } catch (error: any) {
        return NextResponse.json({ data: [], totalCount: 0, page: 1, pageSize: 15, error: error.message }, { status: 500 });
    }
}
