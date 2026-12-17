import { NextResponse } from 'next/server';
import {
    getLinkedInLeads, getLinkedInConversations, getLinkedInQuota,
    buildConversationThreads, LINKEDIN_ACCOUNTS, LINKEDIN_BATCHES, getAccountMeta, isDateInRange,
    isLeadInDateRange, normalizeDateBoundary, clearLinkedInCache,
} from '@/lib/services/linkedin-sheets';

export async function GET(req: Request) {
    try {
        const { searchParams } = new URL(req.url);
        const refresh = searchParams.get('refresh') === 'true';
        if (refresh) {
            clearLinkedInCache();
        }
        const fromParam = searchParams.get('from');
        const toParam = searchParams.get('to');
        const fromDate = normalizeDateBoundary(fromParam, false);
        const toDate = normalizeDateBoundary(toParam, true);

        const [allLeads, allMessages, allQuota] = await Promise.all([
            getLinkedInLeads(refresh),
            getLinkedInConversations(refresh),
            getLinkedInQuota(refresh),
        ]);

        // Date-filtered data across ALL batches (feeds the per-batch comparison table).
        const datedLeads = (fromDate || toDate)
            ? allLeads.filter(l => isLeadInDateRange(l, fromDate, toDate))
            : allLeads;

        const datedMessages = (fromDate || toDate)
            ? allMessages.filter(m => isDateInRange(m.sentAt, fromDate, toDate))
            : allMessages;

        // Optional batch filter: ?batch=old,new_1 (empty / missing = all batches).
        const validBatches = new Set<string>(LINKEDIN_BATCHES.map(b => b.id));
        const batchFilter = (searchParams.get('batch') || '')
            .split(',')
            .map(s => s.trim())
            .filter(s => validBatches.has(s));
        const inSelectedBatch = (b: string) => batchFilter.length === 0 || batchFilter.includes(b);

        const leads = datedLeads.filter(l => inSelectedBatch(l.batch));
        const messages = datedMessages.filter(m => inSelectedBatch(m.batch));

        const quota = (fromDate || toDate)
            ? allQuota.filter(q => isDateInRange(q.date || q.lastSentAt, fromDate, toDate))
            : allQuota;

        // A lead counts as "accepted / connected" only when both Status and
        // Connection Status (from the Leads sheet) are filled in.
        const connected = leads.filter(l => l.status.trim() && l.connectionStatus.trim()).length;
        const notConnected = leads.length - connected;

        // A connection request has gone out once Status is populated — this is the
        // correct denominator for connection rate. (Quota Tracker's "Sent Count" is a
        // daily-reset counter, not a cumulative total, so it can't be used here — it
        // previously produced rates over 100%.)
        const requestsSent = leads.filter(l => l.status.trim()).length;

        // A lead counts as "replied" when the Reply Text column has content.
        const repliedLeads = leads.filter(l => l.replyText.trim());
        const replied = repliedLeads.length;
        const uniqueChats = new Set(messages.map(m => m.chatId).filter(Boolean)).size;
        const totalDailyCap = quota.reduce((sum, q) => sum + q.dailyCap, 0);
        const totalSentToday = quota.reduce((sum, q) => sum + q.sentCount, 0);
        const totalRemaining = quota.reduce((sum, q) => sum + q.remainingQuota, 0);

        const allThreads = buildConversationThreads(datedMessages, datedLeads);
        const threads = batchFilter.length === 0 ? allThreads : allThreads.filter(t => inSelectedBatch(t.batch));

        // Batch bifurcation across the Leads and Conversations tabs.
        // Always shows every batch (ignores the batch filter) so batches can be compared.
        // Quota Tracker has no batch split, so it's left out of this breakdown.
        const batchBreakdown = LINKEDIN_BATCHES.map(({ id: batch }) => {
            const batchLeads = datedLeads.filter(l => l.batch === batch);
            const batchConnected = batchLeads.filter(l => l.status.trim() && l.connectionStatus.trim()).length;
            const batchRequestsSent = batchLeads.filter(l => l.status.trim()).length;
            const batchReplied = batchLeads.filter(l => l.replyText.trim()).length;
            const batchThreads = allThreads.filter(t => t.batch === batch);

            return {
                batch,
                totalLeads: batchLeads.length,
                requestsSent: batchRequestsSent,
                connectedLeads: batchConnected,
                notConnectedLeads: batchLeads.length - batchConnected,
                repliedLeads: batchReplied,
                conversations: batchThreads.length,
                messages: batchThreads.reduce((sum, t) => sum + t.messages.length, 0),
            };
        });

        // Per-account bifurcation across Leads, Conversations & Quota Tracker.
        // Restricted to the known LinkedIn sender accounts only — stray/unknown
        // Account IDs picked up from the sheet (e.g. test rows) are excluded.
        const accountBreakdown = LINKEDIN_ACCOUNTS.map(acc => {
            const meta = getAccountMeta(acc.accountId);
            const accountLeads = leads.filter(l => acc.accountIds.includes(l.accountId) || l.accountId === acc.accountId);
            const accountConnected = accountLeads.filter(l => l.status.trim() && l.connectionStatus.trim()).length;
            const accountRequestsSent = accountLeads.filter(l => l.status.trim()).length;
            const accountReplied = accountLeads.filter(l => l.replyText.trim()).length;
            const accountThreads = threads.filter(t => acc.accountIds.includes(t.accountId) || t.accountId === acc.accountId);
            const accountQuota = quota.filter(q => acc.accountIds.includes(q.accountId) || q.accountId === acc.accountId);

            return {
                accountId: acc.accountId,
                name: meta.name,
                color: meta.color,
                totalLeads: accountLeads.length,
                requestsSent: accountRequestsSent,
                connectedLeads: accountConnected,
                notConnectedLeads: accountLeads.length - accountConnected,
                repliedLeads: accountReplied,
                conversations: accountThreads.length,
                messages: accountThreads.reduce((sum, t) => sum + t.messages.length, 0),
                quota: {
                    dailyCap: accountQuota.reduce((sum, q) => sum + q.dailyCap, 0),
                    sentCount: accountQuota.reduce((sum, q) => sum + q.sentCount, 0),
                    remaining: accountQuota.reduce((sum, q) => sum + q.remainingQuota, 0),
                },
            };
        }).sort((a, b) => b.totalLeads - a.totalLeads);

        return NextResponse.json({
            totalLeads: leads.length,
            connectedLeads: connected,
            notConnectedLeads: notConnected,
            repliedLeads: replied,
            totalMessages: messages.length,
            uniqueConversations: uniqueChats,
            quota: {
                dailyCap: totalDailyCap,
                sentCount: totalSentToday,
                remaining: totalRemaining,
            },
            // Connection rate = accepted/connected leads ÷ connection requests sent
            // (leads with a non-empty Status), not ÷ total leads.
            requestsSent,
            accountBreakdown,
            batchBreakdown,
            // Actual reply content, from the Leads sheet "Reply Text" column.
            replies: repliedLeads
                .map(l => ({
                    personId: l.personId,
                    fullName: l.fullName,
                    companyName: l.companyName,
                    accountId: l.accountId,
                    accountName: getAccountMeta(l.accountId).name,
                    batch: l.batch,
                    replyText: l.replyText,
                    lastActionSentAt: l.lastActionSentAt,
                }))
                .sort((a, b) => new Date(b.lastActionSentAt).getTime() - new Date(a.lastActionSentAt).getTime()),
        });
    } catch (error: any) {
        return NextResponse.json({ error: error.message }, { status: 500 });
    }
}
