import { NextRequest, NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { resolveCampaignRangeFromParams } from '@/lib/campaign-date-range';
import { getCampaignVoiceExportRows, type CampaignVoiceExportRow } from '@/lib/services/campaign-voice';

export const dynamic = 'force-dynamic';

const SORTS = ['newest', 'oldest', 'longest', 'shortest', 'highest_cost'] as const;

function fmtDate(iso?: string | null): string {
    if (!iso) return '';
    const d = new Date(iso);
    return isNaN(d.getTime()) ? '' : d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

/** One flat row per filtered call: call outcome columns first, then that lead's contact details. */
function toFlatRow(r: CampaignVoiceExportRow, origin: string): Record<string, string | number> {
    const { call, lead } = r;
    const leadName = lead?.full_name || [lead?.first_name, lead?.last_name].filter(Boolean).join(' ') || call.leadName || '';
    return {
        'Call Date': fmtDate(call.callDate),
        'Lead Name': leadName,
        'Phone (dialled)': call.phone || '',
        'Campaign': call.campaignAlias || call.campaignName || '',
        'Touch': `Call ${call.callNumber}`,
        'Direction': call.isInbound ? 'Inbound' : 'Outbound',
        'Call Status': call.status || '',
        'Sentiment': call.rawSentiment || call.sentiment || '',
        'Sentiment Score': call.sentimentScore ?? '',
        'Duration (sec)': call.durationSeconds ?? 0,
        'Cost (INR)': call.costUsd ?? '',
        'Summary': call.summary || '',
        'Note': call.note || '',
        'Recording URL': call.recordingUrl || '',
        'Designation': lead?.designation || '',
        'Company': lead?.company_name || call.companyName || '',
        'Company Website': lead?.company_website || '',
        'Industry': lead?.industry || '',
        'Email': lead?.email || '',
        'Personal Email': lead?.personal_email || '',
        'Mobile': lead?.mobile_number || '',
        'Mobile 2': lead?.mobile_number_2 || '',
        'Company Phone': lead?.company_phone || '',
        'LinkedIn': lead?.linkedin_url || '',
        'City': lead?.city || '',
        'State': lead?.state || '',
        'Country': lead?.country || '',
        'Timezone': lead?.timezone || '',
        'Lead Source': lead?.source_name || '',
        'Assigned To': lead?.assigned_lead || '',
        'Lead ID': call.leadId || '',
        'Call ID': call.id,
        'Call Details Link': call.leadId ? `${origin}/dashboard/campaigns/voice/call/${call.leadId}` : '',
    };
}

const PHONE_LIKE = /^[+\-]?[\d\s().-]+$/;

/** Stops spreadsheet apps from running cell text as a formula (CSV/formula injection). */
function csvCell(value: string | number): string {
    let s = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(s) && !PHONE_LIKE.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
}

function toCsv(rows: Record<string, string | number>[]): string {
    const cols = Object.keys(rows[0]);
    const lines = [cols.map(csvCell).join(','), ...rows.map(r => cols.map(c => csvCell(r[c])).join(','))];
    return '﻿' + lines.join('\r\n'); // BOM so Excel reads UTF-8 (Arabic/Hindi names) correctly
}

function toXlsx(rows: Record<string, string | number>[]): Buffer {
    const ws = XLSX.utils.json_to_sheet(rows);
    const cols = Object.keys(rows[0]);
    ws['!cols'] = cols.map(c => ({ wch: Math.min(60, Math.max(c.length + 2, 14)) }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Filtered Call Logs');
    return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

function slug(v: string | null): string {
    return (v || 'all').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'all';
}

export async function GET(req: NextRequest) {
    try {
        const { searchParams } = new URL(req.url);
        const format = searchParams.get('format') === 'csv' ? 'csv' : 'xlsx';
        const sortParam = searchParams.get('sort') || '';
        const callNumberParam = searchParams.get('callNumber');
        const campaignIds = searchParams.getAll('campaignId');
        const { from, to } = resolveCampaignRangeFromParams(searchParams);

        const rows = await getCampaignVoiceExportRows({
            search: searchParams.get('search') || undefined,
            from,
            to,
            status: searchParams.get('status') || undefined,
            sentiment: searchParams.get('sentiment') || undefined,
            direction: searchParams.get('direction') || undefined,
            sort: (SORTS as readonly string[]).includes(sortParam) ? (sortParam as (typeof SORTS)[number]) : undefined,
            callNumber: callNumberParam ? parseInt(callNumberParam, 10) : undefined,
            campaignIds: campaignIds.length > 0 ? campaignIds : undefined,
        });

        if (rows.length === 0) {
            return NextResponse.json({ error: 'No call records match the current filters.' }, { status: 404 });
        }

        const flat = rows.map(r => toFlatRow(r, req.nextUrl.origin));
        const stamp = new Date().toISOString().slice(0, 10);
        const base = `voice-call-logs_${slug(searchParams.get('status'))}_${slug(searchParams.get('sentiment'))}_${stamp}`;

        const body = format === 'csv' ? toCsv(flat) : new Uint8Array(toXlsx(flat));
        return new NextResponse(body, {
            status: 200,
            headers: {
                'Content-Type': format === 'csv'
                    ? 'text/csv; charset=utf-8'
                    : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'Content-Disposition': `attachment; filename="${base}.${format}"`,
                'X-Export-Row-Count': String(flat.length),
                'Cache-Control': 'no-store',
            },
        });
    } catch (error: any) {
        console.error('[API /api/campaigns/voice/calls/export] error:', error);
        return NextResponse.json({ error: error?.message || 'Export failed' }, { status: 500 });
    }
}
