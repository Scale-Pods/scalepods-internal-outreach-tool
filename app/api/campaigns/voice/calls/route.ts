import { NextRequest, NextResponse } from 'next/server';
import { resolveCampaignRangeFromParams } from '@/lib/campaign-date-range';
import {
    getCampaignVoiceCallByLeadId,
    getCampaignVoiceCallByPhone,
    getCampaignVoiceCallLogs,
} from '@/lib/services/campaign-voice';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
    try {
        const { searchParams } = new URL(req.url);

        if (searchParams.get('lookup') === 'true') {
            const leadId = searchParams.get('leadId')?.trim() || '';
            const phone = searchParams.get('phone')?.trim() || '';
            let result = leadId
                ? await getCampaignVoiceCallByLeadId(leadId)
                : { lead: null, call: null, calls: [] };
            if (!result.call && phone) {
                result = await getCampaignVoiceCallByPhone(phone);
            }
            return NextResponse.json(result);
        }

        const page = parseInt(searchParams.get('page') || '1', 10);
        const pageSize = parseInt(searchParams.get('pageSize') || '15', 10);
        const search = searchParams.get('search') || undefined;
        const { from, to } = resolveCampaignRangeFromParams(searchParams);
        const status = searchParams.get('status') || undefined;
        const sentiment = searchParams.get('sentiment') || undefined;
        const direction = searchParams.get('direction') || undefined;
        const sortParam = searchParams.get('sort') || undefined;
        const sort = (['newest', 'oldest', 'longest', 'shortest', 'highest_cost'] as const).includes(sortParam as any)
            ? (sortParam as 'newest' | 'oldest' | 'longest' | 'shortest' | 'highest_cost')
            : undefined;
        const callNumberParam = searchParams.get('callNumber');
        const callNumber = callNumberParam ? parseInt(callNumberParam, 10) : undefined;
        const campaignIds = searchParams.getAll('campaignId');

        const result = await getCampaignVoiceCallLogs({
            page,
            pageSize,
            search,
            from,
            to,
            status,
            sentiment,
            direction,
            sort,
            callNumber,
            campaignIds: campaignIds.length > 0 ? campaignIds : undefined,
        });

        return NextResponse.json(result);
    } catch (error: any) {
        console.error('[API /api/campaigns/voice/calls] error:', error);
        const errorMessage = error?.message || error?.details || (typeof error === 'object' ? JSON.stringify(error) : String(error));
        return NextResponse.json({
            error: errorMessage || 'Internal Server Error',
            code: error?.code || null,
            details: error?.details || null,
        }, { status: 500 });
    }
}

