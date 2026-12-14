import { NextResponse } from 'next/server';
import { streamedJson } from '@/lib/api/streamed-json';
import { getLinkedInLeads, LINKEDIN_ACCOUNTS, clearLinkedInCache } from '@/lib/services/linkedin-sheets';

export async function GET(req: Request) {
    try {
        const { searchParams } = new URL(req.url);
        const refresh = searchParams.get('refresh') === 'true';
        if (refresh) {
            clearLinkedInCache();
        }
        const leads = await getLinkedInLeads(refresh);
        return streamedJson(
            { data: leads, accounts: LINKEDIN_ACCOUNTS },
            { 'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=180' }
        );
    } catch (error: any) {
        return NextResponse.json({ data: [], accounts: LINKEDIN_ACCOUNTS, error: error.message }, { status: 500 });
    }
}
