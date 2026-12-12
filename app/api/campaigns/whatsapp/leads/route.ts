import { NextRequest, NextResponse } from 'next/server';
import { resolveCampaignRangeFromParams } from '@/lib/campaign-date-range';
import {
    getCampaignWaLeadDetail,
    getCampaignWaLeadDetailByPhone,
    getCampaignWaLeads,
} from '@/lib/services/campaign-whatsapp';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
    try {
        const { searchParams } = new URL(req.url);
        const lookupLeadId = searchParams.get('leadId')?.trim() || '';
        const lookupPhone = searchParams.get('phone')?.trim() || '';
        if (searchParams.get('lookup') === 'true' && (lookupLeadId || lookupPhone)) {
            let lead = lookupLeadId ? await getCampaignWaLeadDetail(lookupLeadId) : null;
            if (!lead && lookupPhone) {
                lead = await getCampaignWaLeadDetailByPhone(lookupPhone);
            }
            return NextResponse.json({ lead });
        }

        const page = parseInt(searchParams.get('page') || '1', 10);
        const pageSize = parseInt(searchParams.get('pageSize') || '15', 10);
        const search = searchParams.get('search') || undefined;
        const { from, to } = resolveCampaignRangeFromParams(searchParams);
        const replyStatus = searchParams.get('replyStatus') || undefined;
        const leadStatus = searchParams.get('leadStatus') || undefined;
        const failureCategory = searchParams.get('failureCategory') || undefined;
        const sortBy = searchParams.get('sortBy') || undefined;
        const campaignIds = searchParams.getAll('campaignId');

        const result = await getCampaignWaLeads({
            page,
            pageSize,
            search,
            from,
            to,
            replyStatus,
            leadStatus,
            failureCategory,
            sortBy,
            campaignIds: campaignIds.length > 0 ? campaignIds : undefined,
        });

        return NextResponse.json(result);
    } catch (error: any) {
        console.error('[API /api/campaigns/whatsapp/leads] error:', error);
        const errorMessage = error?.message || error?.details || (typeof error === 'object' ? JSON.stringify(error) : String(error));
        return NextResponse.json({
            error: errorMessage || 'Internal Server Error',
            code: error?.code || null,
            details: error?.details || null,
        }, { status: 500 });
    }
}
