import { NextResponse } from 'next/server';
import { getCampaignWaLeadDetail } from '@/lib/services/campaign-whatsapp';

export const dynamic = 'force-dynamic';

// Public, unauthenticated lookup for the shareable campaign WhatsApp chat link.
// Keyed by outreach_leads.id (a UUID, unguessable) — same model as the voice call share link.
// Only what the chat view needs is returned; email and other contact fields are stripped.
export async function GET(
    req: Request,
    { params }: { params: Promise<{ leadId: string }> }
) {
    const { leadId } = await params;

    try {
        const lead = await getCampaignWaLeadDetail(decodeURIComponent(leadId));
        if (!lead) {
            return NextResponse.json({ error: 'Lead not found' }, { status: 404 });
        }

        const { email, city, country, firstName, lastName, createdAt, updatedAt, ...safe } = lead;
        return NextResponse.json({ lead: safe });
    } catch (error: any) {
        console.error('[API /api/public/campaign-whatsapp] error:', error);
        return NextResponse.json({ error: error?.message || 'Internal Server Error' }, { status: 500 });
    }
}
