"use client";

import { useState, useEffect, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import {
    XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
    AreaChart, Area, BarChart, Bar, Cell
} from "recharts";
import { TrendingUp, Users, MessageSquare, Send, RefreshCw, Gauge, Reply, ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SPLoader } from "@/components/sp-loader";
import { cn } from "@/lib/utils";
import { LINKEDIN_ACCOUNTS, LINKEDIN_BATCHES, getBatchLabel, getAccountMeta, buildConversationThreads, isDateInRange, isLeadInDateRange, normalizeDateBoundary, type LinkedInQuota, type LinkedInLead, type LinkedInMessage, type DataBatch } from "@/lib/services/linkedin-sheets";
import { LinkedInAccountBadge, LinkedInBatchBadge, accountColorClasses, batchColorClasses, BATCH_ACTIVE_TEXT } from "@/components/dashboard/linkedin-account-badge";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { useCampaignDateRange } from "@/context/CampaignDateContext";
import { getLinkedInClientCache, fetchLinkedInClient, prefetchLinkedInSections } from "@/lib/services/linkedin-client-cache";

const BATCH_HEX: Record<DataBatch, string> = {
    old: '#f59e0b',
    new: '#14b8a6',
    new_1: '#6366f1',
    us_ecom: '#d946ef',
};

const ACCOUNT_HEX: Record<string, string> = {
    blue: '#3b82f6',
    violet: '#8b5cf6',
    emerald: '#10b981',
    amber: '#f59e0b',
    cyan: '#06b6d4',
    slate: '#94a3b8',
};

export default function LinkedInAnalyticsPage() {
    const [quota, setQuota] = useState<LinkedInQuota[]>(() => {
        const cached = getLinkedInClientCache<{ data: LinkedInQuota[] }>("/api/linkedin/quota");
        return cached?.data || [];
    });
    const [leads, setLeads] = useState<LinkedInLead[]>(() => {
        const cached = getLinkedInClientCache<{ leads: LinkedInLead[] }>("/api/linkedin/conversations");
        return cached?.leads || [];
    });
    const [messages, setMessages] = useState<LinkedInMessage[]>(() => {
        const cached = getLinkedInClientCache<{ messages: LinkedInMessage[] }>("/api/linkedin/conversations");
        return cached?.messages || [];
    });
    const [loading, setLoading] = useState(() => {
        const hasQuota = !!getLinkedInClientCache("/api/linkedin/quota");
        const hasConv = !!getLinkedInClientCache("/api/linkedin/conversations");
        return !hasQuota || !hasConv;
    });
    const [refreshing, setRefreshing] = useState(false);
    const { dateRange, setDateRange } = useCampaignDateRange();
    const [repliesPage, setRepliesPage] = useState(1);
    const repliesPerPage = 10;
    const [batchFilter, setBatchFilter] = useState<DataBatch[]>([]);
    const toggleBatchFilter = (b: DataBatch) =>
        setBatchFilter(prev => prev.includes(b) ? prev.filter(x => x !== b) : [...prev, b]);

    const fetchData = async (force = false) => {
        const hasQuota = !!getLinkedInClientCache("/api/linkedin/quota");
        const hasConv = !!getLinkedInClientCache("/api/linkedin/conversations");
        if (force) {
            setRefreshing(true);
        } else if (!hasQuota || !hasConv) {
            setLoading(true);
        }

        try {
            const [quotaJson, convJson] = await Promise.all([
                fetchLinkedInClient<{ data: LinkedInQuota[] }>("/api/linkedin/quota", force),
                fetchLinkedInClient<{ leads: LinkedInLead[]; messages: LinkedInMessage[] }>("/api/linkedin/conversations", force),
            ]);
            setQuota(quotaJson.data || []);
            setLeads(convJson.leads || []);
            setMessages(convJson.messages || []);
        } catch (e) {
            console.error("LinkedIn analytics fetch error", e);
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    };

    useEffect(() => {
        fetchData(false);
    }, []);

    useEffect(() => {
        prefetchLinkedInSections();
    }, []);

    // Date-filtered data across ALL batches (feeds the per-batch comparison table).
    const datedData = useMemo(() => {
        if (!dateRange?.from) {
            return { quota, leads, messages };
        }
        const from = normalizeDateBoundary(dateRange.from, false);
        const to = normalizeDateBoundary(dateRange.to || dateRange.from, true);

        return {
            quota: quota.filter(q => isDateInRange(q.date || q.lastSentAt, from, to)),
            leads: leads.filter(l => isLeadInDateRange(l, from, to)),
            messages: messages.filter(m => isDateInRange(m.sentAt, from, to)),
        };
    }, [quota, leads, messages, dateRange]);

    // Same data narrowed to the selected batches (empty = all). Quota Tracker has no batch split.
    const filteredData = useMemo(() => {
        if (batchFilter.length === 0) return datedData;
        return {
            quota: datedData.quota,
            leads: datedData.leads.filter(l => batchFilter.includes(l.batch)),
            messages: datedData.messages.filter(m => batchFilter.includes(m.batch)),
        };
    }, [datedData, batchFilter]);

    const stats = useMemo(() => {
        const { quota: fQuota, leads: fLeads, messages: fMessages } = filteredData;
        const totalSent = fQuota.reduce((sum, q) => sum + q.sentCount, 0);
        const totalCap = fQuota.reduce((sum, q) => sum + q.dailyCap, 0);
        const totalRemaining = fQuota.reduce((sum, q) => sum + q.remainingQuota, 0);
        const requestsSent = fLeads.filter(l => l.status.trim()).length;
        const connected = fLeads.filter(l => l.status.trim() && l.connectionStatus.trim()).length;
        const connectionRate = requestsSent > 0 ? ((connected / requestsSent) * 100).toFixed(1) + "%" : "0%";

        // Replies — leads with content in the Reply Text column from the Leads sheet.
        const repliedLeads = fLeads.filter(l => l.replyText.trim());

        const statusCounts: Record<string, number> = {};
        fLeads.forEach(l => {
            const key = (l.connectionStatus || 'Unknown').trim() || 'Unknown';
            statusCounts[key] = (statusCounts[key] || 0) + 1;
        });

        return {
            totalSent, totalCap, totalRemaining, connected, connectionRate,
            requestsSent,
            totalLeads: fLeads.length,
            totalMessages: fMessages.length,
            statusData: Object.entries(statusCounts).map(([name, value]) => ({ name, value })),
            replied: repliedLeads.length,
            replies: repliedLeads
                .map(l => ({
                    personId: l.personId,
                    fullName: l.fullName,
                    companyName: l.companyName,
                    accountId: l.accountId,
                    batch: l.batch,
                    replyText: l.replyText,
                    lastActionSentAt: l.lastActionSentAt,
                }))
                .sort((a, b) => new Date(b.lastActionSentAt).getTime() - new Date(a.lastActionSentAt).getTime()),
        };
    }, [filteredData]);

    useEffect(() => { setRepliesPage(1); }, [dateRange, batchFilter]);

    const totalRepliesPages = Math.ceil(stats.replies.length / repliesPerPage) || 1;
    const paginatedReplies = stats.replies.slice((repliesPage - 1) * repliesPerPage, repliesPage * repliesPerPage);

    const quotaTrend = useMemo(() => {
        const groups: Record<string, { date: string; sent: number; cap: number }> = {};
        filteredData.quota.forEach(q => {
            if (!q.date) return;
            if (!groups[q.date]) groups[q.date] = { date: q.date, sent: 0, cap: 0 };
            groups[q.date].sent += q.sentCount;
            groups[q.date].cap += q.dailyCap;
        });
        return Object.values(groups).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()).slice(-14);
    }, [filteredData.quota]);

    // Bifurcation by LinkedIn sender Account ID, joined across Leads, Conversations & Quota Tracker.
    const allThreads = useMemo(() => buildConversationThreads(datedData.messages, datedData.leads), [datedData.messages, datedData.leads]);
    const threads = useMemo(
        () => batchFilter.length === 0 ? allThreads : allThreads.filter(t => batchFilter.includes(t.batch)),
        [allThreads, batchFilter]
    );

    // Batch bifurcation, one row per sheet batch. Always shows every batch (ignores the
    // batch filter) so batches can be compared. Quota Tracker has no batch split.
    const batchBreakdown = useMemo(() => {
        return LINKEDIN_BATCHES.map(({ id: batch }) => {
            const batchLeads = datedData.leads.filter(l => l.batch === batch);
            const batchConnected = batchLeads.filter(l => l.status.trim() && l.connectionStatus.trim()).length;
            const batchRequestsSent = batchLeads.filter(l => l.status.trim()).length;
            const batchReplied = batchLeads.filter(l => l.replyText.trim()).length;
            const batchThreads = allThreads.filter(t => t.batch === batch);
            return {
                batch,
                totalLeads: batchLeads.length,
                requestsSent: batchRequestsSent,
                connected: batchConnected,
                notConnected: batchLeads.length - batchConnected,
                replied: batchReplied,
                conversations: batchThreads.length,
                messages: batchThreads.reduce((sum, t) => sum + t.messages.length, 0),
            };
        });
    }, [datedData.leads, allThreads]);

    const accountBreakdown = useMemo(() => {
        // Restricted to the known LinkedIn sender accounts only — stray/unknown
        // Account IDs picked up from the sheet (e.g. test rows) are excluded.
        return LINKEDIN_ACCOUNTS.map(acc => {
            const meta = getAccountMeta(acc.accountId);
            const accountLeads = filteredData.leads.filter(l => acc.accountIds.includes(l.accountId) || l.accountId === acc.accountId);
            const accountConnected = accountLeads.filter(l => l.status.trim() && l.connectionStatus.trim()).length;
            const accountRequestsSent = accountLeads.filter(l => l.status.trim()).length;
            const accountReplied = accountLeads.filter(l => l.replyText.trim()).length;
            const accountThreads = threads.filter(t => acc.accountIds.includes(t.accountId) || t.accountId === acc.accountId);
            const accountQuota = filteredData.quota.filter(q => acc.accountIds.includes(q.accountId) || q.accountId === acc.accountId);
            return {
                accountId: acc.accountId,
                name: meta.name,
                color: meta.color,
                totalLeads: accountLeads.length,
                requestsSent: accountRequestsSent,
                connected: accountConnected,
                notConnected: accountLeads.length - accountConnected,
                replied: accountReplied,
                conversations: accountThreads.length,
                messages: accountThreads.reduce((sum, t) => sum + t.messages.length, 0),
                dailyCap: accountQuota.reduce((sum, q) => sum + q.dailyCap, 0),
                sentCount: accountQuota.reduce((sum, q) => sum + q.sentCount, 0),
                remaining: accountQuota.reduce((sum, q) => sum + q.remainingQuota, 0),
            };
        }).sort((a, b) => b.totalLeads - a.totalLeads);
    }, [filteredData.leads, filteredData.quota, threads]);

    if (loading) return <SPLoader />;

    return (
        <div className="space-y-6 p-6 lg:p-8 bg-slate-50/30 min-h-screen">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900 tracking-tight">LinkedIn Analytics</h1>
                    <p className="text-slate-500 text-sm">Quota usage, connections and messaging performance</p>
                </div>
                <div className="flex items-center gap-2 flex-wrap shrink-0">
                    <div className="flex items-center bg-slate-100 rounded-lg p-1 gap-0.5">
                        <button
                            onClick={() => setBatchFilter([])}
                            className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all ${batchFilter.length === 0 ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                            All
                        </button>
                        {LINKEDIN_BATCHES.map(b => (
                            <button
                                key={b.id}
                                onClick={() => toggleBatchFilter(b.id)}
                                className={`px-3 py-1.5 rounded-md text-xs font-bold whitespace-nowrap transition-all ${batchFilter.includes(b.id) ? `bg-white shadow-sm ${BATCH_ACTIVE_TEXT[b.id]}` : 'text-slate-500 hover:text-slate-700'}`}
                            >
                                {b.label}
                            </button>
                        ))}
                    </div>
                    <DateRangePicker
                        value={dateRange}
                        onUpdate={({ range, label }) => setDateRange(range, label)}
                    />
                    <Button variant="outline" size="sm" onClick={() => fetchData(true)} disabled={refreshing} className="h-10 px-4 gap-2 border-slate-200">
                        <RefreshCw className={cn("h-4 w-4 text-slate-600", refreshing && "animate-spin")} /> {refreshing ? "Refreshing..." : "Refresh"}
                    </Button>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
                <EnhancedAnalyticCard title="Outbound Pulses" value={stats.totalSent.toLocaleString()} label="Total Invites/Msgs Sent" icon={Send} color="text-blue-600" bg="bg-blue-50" />
                <EnhancedAnalyticCard title="Quota Remaining" value={stats.totalRemaining.toLocaleString()} label={`Of ${stats.totalCap.toLocaleString()} daily cap`} icon={Gauge} color="text-amber-600" bg="bg-amber-50" />
                <EnhancedAnalyticCard title="Connection Rate" value={stats.connectionRate} label={`${stats.connected} of ${stats.requestsSent} requests sent`} icon={TrendingUp} color="text-indigo-600" bg="bg-indigo-50" />
                <EnhancedAnalyticCard title="Replied" value={stats.replied.toLocaleString()} label="Leads with a reply" icon={Reply} color="text-cyan-600" bg="bg-cyan-50" />
                <EnhancedAnalyticCard title="Total Messages" value={stats.totalMessages.toLocaleString()} label="Across all conversations" icon={MessageSquare} color="text-emerald-600" bg="bg-emerald-50" />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <Card className="lg:col-span-2 border-slate-200/60 shadow-sm bg-white overflow-hidden">
                    <CardHeader className="px-6 py-4 border-b border-slate-50">
                        <div>
                            <CardTitle className="text-sm font-bold text-slate-800">Quota Trend</CardTitle>
                            <CardDescription className="text-[11px]">Sent count vs. daily cap by date</CardDescription>
                        </div>
                    </CardHeader>
                    <CardContent className="p-6">
                        <div className="h-[250px] w-full">
                            <ResponsiveContainer width="100%" height="100%">
                                <AreaChart data={quotaTrend} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                    <defs>
                                        <linearGradient id="colorSent" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.1} />
                                            <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                                        </linearGradient>
                                        <linearGradient id="colorCap" x1="0" y1="0" x2="0" y2="1">
                                            <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.1} />
                                            <stop offset="95%" stopColor="#f59e0b" stopOpacity={0} />
                                        </linearGradient>
                                    </defs>
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                    <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} dy={10} />
                                    <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} width={35} />
                                    <Tooltip
                                        contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)', fontSize: '12px', padding: '8px 12px' }}
                                        itemStyle={{ padding: '2px 0' }}
                                    />
                                    <Area type="monotone" dataKey="cap" stroke="#f59e0b" strokeWidth={2.5} fill="url(#colorCap)" name="Daily Cap" animationDuration={1000} />
                                    <Area type="monotone" dataKey="sent" stroke="#3b82f6" strokeWidth={2.5} fill="url(#colorSent)" name="Sent" animationDuration={1000} />
                                </AreaChart>
                            </ResponsiveContainer>
                        </div>
                    </CardContent>
                </Card>

                <Card className="border-slate-200/60 shadow-sm bg-white overflow-hidden">
                    <CardHeader className="px-6 py-4 border-b border-slate-50">
                        <CardTitle className="text-sm font-bold text-slate-800">Connection Status</CardTitle>
                        <CardDescription className="text-[11px]">Leads by connection status</CardDescription>
                    </CardHeader>
                    <CardContent className="p-6">
                        <div className="h-[250px] w-full">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={stats.statusData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 9, fill: '#64748b' }} dy={10} interval={0} angle={-20} textAnchor="end" height={50} />
                                    <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} width={35} />
                                    <Tooltip
                                        cursor={{ fill: '#f8fafc' }}
                                        contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)', fontSize: '12px', padding: '8px 12px' }}
                                    />
                                    <Bar dataKey="value" fill="#6366f1" radius={[6, 6, 0, 0]} barSize={30}>
                                        {stats.statusData.map((_, index) => (
                                            <Cell key={`cell-${index}`} fill={['#6366f1', '#f97316', '#10b981', '#a855f7', '#0ea5e9'][index % 5]} />
                                        ))}
                                    </Bar>
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </CardContent>
                </Card>
            </div>

            <Card className="border-slate-200/60 shadow-sm bg-white overflow-hidden">
                <CardHeader className="px-6 py-4 border-b border-slate-50">
                    <CardTitle className="text-sm font-bold text-slate-800">Data by Batch</CardTitle>
                    <CardDescription className="text-[11px]">Old, New, New 1 and US Ecom batch performance breakdown</CardDescription>
                </CardHeader>
                <CardContent className="p-6 space-y-6">
                    <div className="h-[220px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={batchBreakdown} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                <XAxis dataKey="batch" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} dy={10} tickFormatter={getBatchLabel} />
                                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} width={35} />
                                <Tooltip
                                    cursor={{ fill: '#f8fafc' }}
                                    contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)', fontSize: '12px', padding: '8px 12px' }}
                                />
                                <Bar dataKey="connected" name="Connected" stackId="a" radius={[0, 0, 0, 0]}>
                                    {batchBreakdown.map((row, index) => (
                                        <Cell key={`connected-${index}`} fill={BATCH_HEX[row.batch]} />
                                    ))}
                                </Bar>
                                <Bar dataKey="notConnected" name="Not Connected" stackId="a" radius={[6, 6, 0, 0]} fill="#fca5a5" />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase">
                                <tr className="border-b border-border">
                                    <th className="px-3 py-2.5">Batch</th>
                                    <th className="px-3 py-2.5 text-center">Total Leads</th>
                                    <th className="px-3 py-2.5 text-center">Connection Requests Sent</th>
                                    <th className="px-3 py-2.5 text-center">Connected</th>
                                    <th className="px-3 py-2.5 text-center">Not Connected</th>
                                    <th className="px-3 py-2.5 text-center">Replied</th>
                                    <th className="px-3 py-2.5 text-center">Conversations</th>
                                    <th className="px-3 py-2.5 text-center">Messages</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {batchBreakdown.map(row => (
                                    <tr key={row.batch} className={cn("transition-colors", batchColorClasses(row.batch).split(' ')[0])}>
                                        <td className="px-3 py-2.5"><LinkedInBatchBadge batch={row.batch} /></td>
                                        <td className="px-3 py-2.5 text-center font-bold text-slate-700">{row.totalLeads}</td>
                                        <td className="px-3 py-2.5 text-center font-bold text-blue-700">{row.requestsSent}</td>
                                        <td className="px-3 py-2.5 text-center font-bold text-emerald-700">{row.connected}</td>
                                        <td className="px-3 py-2.5 text-center font-bold text-rose-600">{row.notConnected}</td>
                                        <td className="px-3 py-2.5 text-center font-bold text-cyan-700">{row.replied}</td>
                                        <td className="px-3 py-2.5 text-center text-slate-600">{row.conversations}</td>
                                        <td className="px-3 py-2.5 text-center text-slate-600">{row.messages}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </CardContent>
            </Card>

            <Card className="border-slate-200/60 shadow-sm bg-white overflow-hidden">
                <CardHeader className="px-6 py-4 border-b border-slate-50">
                    <CardTitle className="text-sm font-bold text-slate-800">Bifurcation by Account</CardTitle>
                    <CardDescription className="text-[11px]">Leads, connections, conversations &amp; quota split across the three LinkedIn sender accounts</CardDescription>
                </CardHeader>
                <CardContent className="p-6 space-y-6">
                    <div className="h-[260px] w-full">
                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={accountBreakdown} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} dy={10} />
                                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} width={35} />
                                <Tooltip
                                    cursor={{ fill: '#f8fafc' }}
                                    contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)', fontSize: '12px', padding: '8px 12px' }}
                                />
                                <Bar dataKey="connected" name="Connected" stackId="a" radius={[0, 0, 0, 0]}>
                                    {accountBreakdown.map((row, index) => (
                                        <Cell key={`connected-${index}`} fill={ACCOUNT_HEX[row.color] || ACCOUNT_HEX.slate} />
                                    ))}
                                </Bar>
                                <Bar dataKey="notConnected" name="Not Connected" stackId="a" radius={[6, 6, 0, 0]} fill="#fca5a5" />
                            </BarChart>
                        </ResponsiveContainer>
                    </div>

                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase">
                                <tr className="border-b border-border">
                                    <th className="px-3 py-2.5">Account</th>
                                    <th className="px-3 py-2.5 text-center">Total Leads</th>
                                    <th className="px-3 py-2.5 text-center">Connection Requests Sent</th>
                                    <th className="px-3 py-2.5 text-center">Connected</th>
                                    <th className="px-3 py-2.5 text-center">Not Connected</th>
                                    <th className="px-3 py-2.5 text-center">Replied</th>
                                    <th className="px-3 py-2.5 text-center">Conversations</th>
                                    <th className="px-3 py-2.5 text-center">Messages</th>
                                    <th className="px-3 py-2.5 text-center">Daily Cap</th>
                                    <th className="px-3 py-2.5 text-center">Sent Today</th>
                                    <th className="px-3 py-2.5 text-center">Remaining Quota</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {accountBreakdown.map(row => (
                                    <tr key={row.accountId} className={cn("transition-colors", accountColorClasses(row.color).split(' ')[0])}>
                                        <td className="px-3 py-2.5"><LinkedInAccountBadge accountId={row.accountId} /></td>
                                        <td className="px-3 py-2.5 text-center font-bold text-slate-700">{row.totalLeads}</td>
                                        <td className="px-3 py-2.5 text-center font-bold text-blue-700">{row.requestsSent}</td>
                                        <td className="px-3 py-2.5 text-center font-bold text-emerald-700">{row.connected}</td>
                                        <td className="px-3 py-2.5 text-center font-bold text-rose-600">{row.notConnected}</td>
                                        <td className="px-3 py-2.5 text-center font-bold text-cyan-700">{row.replied}</td>
                                        <td className="px-3 py-2.5 text-center text-slate-600">{row.conversations}</td>
                                        <td className="px-3 py-2.5 text-center text-slate-600">{row.messages}</td>
                                        <td className="px-3 py-2.5 text-center text-slate-600">{row.dailyCap}</td>
                                        <td className="px-3 py-2.5 text-center text-slate-600">{row.sentCount}</td>
                                        <td className="px-3 py-2.5 text-center font-bold text-slate-900">{row.remaining}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </CardContent>
            </Card>

            <Card className="border-slate-200/60 shadow-sm bg-white overflow-hidden">
                <CardHeader className="px-6 py-4 border-b border-slate-50">
                    <CardTitle className="text-sm font-bold text-slate-800">Replies</CardTitle>
                    <CardDescription className="text-[11px]">Actual reply content, from the Reply Text column in the Leads sheet</CardDescription>
                </CardHeader>
                <CardContent className="p-6">
                    {stats.replies.length === 0 ? (
                        <p className="text-sm text-slate-400 py-6 text-center">{loading ? "Loading..." : "No replies yet"}</p>
                    ) : (
                        <>
                            <div className="space-y-3">
                                {paginatedReplies.map(r => (
                                    <div key={`${r.batch}:${r.personId}`} className="rounded-lg border border-border bg-slate-50/60 p-4">
                                        <div className="flex items-start justify-between gap-3 mb-2">
                                            <div className="min-w-0">
                                                <p className="text-sm font-bold text-slate-900 truncate">{r.fullName}</p>
                                                <p className="text-xs text-slate-500 truncate">{r.companyName}</p>
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                <LinkedInAccountBadge accountId={r.accountId} />
                                                <LinkedInBatchBadge batch={r.batch} />
                                            </div>
                                        </div>
                                        <p className="text-sm text-slate-700 whitespace-pre-wrap">{r.replyText}</p>
                                    </div>
                                ))}
                            </div>
                            <div className="flex items-center justify-between mt-4 pt-3 border-t border-border">
                                <p className="text-[11px] text-slate-500">
                                    <span className="font-bold text-slate-900">{stats.replies.length}</span> replies
                                </p>
                                {totalRepliesPages > 1 && (
                                    <div className="flex items-center gap-1">
                                        <Button variant="outline" size="sm" disabled={repliesPage === 1} onClick={() => setRepliesPage(p => p - 1)} className="h-7 w-7 p-0"><ChevronLeft className="h-3.5 w-3.5" /></Button>
                                        <span className="text-[11px] font-bold text-slate-600 px-2">{repliesPage}/{totalRepliesPages}</span>
                                        <Button variant="outline" size="sm" disabled={repliesPage === totalRepliesPages} onClick={() => setRepliesPage(p => p + 1)} className="h-7 w-7 p-0"><ChevronRight className="h-3.5 w-3.5" /></Button>
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}

function EnhancedAnalyticCard({ title, value, label, icon: Icon, color, bg }: any) {
    return (
        <Card className="border-slate-200/60 shadow-sm bg-white hover:border-blue-200 transition-all duration-200 group">
            <CardContent className="p-6">
                <div className="flex items-start justify-between">
                    <div className="space-y-1">
                        <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">{title}</p>
                        <h3 className="text-2xl font-bold text-slate-900">{value}</h3>
                        <p className="text-xs font-medium text-slate-400">{label}</p>
                    </div>
                    <div className={cn("p-3 rounded-xl transition-colors group-hover:scale-110 duration-200", bg, color)}>
                        <Icon className="h-5 w-5" />
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}
