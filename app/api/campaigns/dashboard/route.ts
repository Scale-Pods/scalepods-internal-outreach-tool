import { NextRequest, NextResponse } from 'next/server';
import { resolveCampaignRangeFromParams } from '@/lib/campaign-date-range';
import { getCampaignsDashboardStats, getCampaignsSummary } from '@/lib/services/campaigns';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
    try {
        const { searchParams } = new URL(req.url);
        // Without dates the range is the last 7 days; all-time views have to ask for it.
        const { from, to } = searchParams.get('allTime') === 'true'
            ? { from: undefined, to: undefined }
            : resolveCampaignRangeFromParams(searchParams);
        // The master dashboard only needs the top-line stats, not the
        // per-campaign breakdown — skip that extra full-table aggregate RPC
        // for it to cut one more round trip off the hot path.
        const skipCampaigns = searchParams.get('skipCampaigns') === 'true';

        const [stats, campaigns] = await Promise.all([
            getCampaignsDashboardStats({ from, to }),
            skipCampaigns ? Promise.resolve([]) : getCampaignsSummary({ from, to }),
        ]);

        return NextResponse.json({
            ...stats,
            campaigns,
        });
    } catch (error: any) {
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}
