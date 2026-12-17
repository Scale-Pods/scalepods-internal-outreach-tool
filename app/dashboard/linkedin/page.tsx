"use client";

import { Card, CardContent } from "@/components/ui/card";
import {
    Users, MessageCircle, Send, Percent, Gauge, RefreshCw, CheckCircle2, XCircle, Reply, ChevronLeft, ChevronRight,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/utils";
import { SPLoader } from "@/components/sp-loader";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { useCampaignDateRange } from "@/context/CampaignDateContext";
import { LinkedInAccountBadge, LinkedInBatchBadge, accountColorClasses, batchColorClasses, BATCH_ACTIVE_TEXT } from "@/components/dashboard/linkedin-account-badge";
import { LINKEDIN_BATCHES, type DataBatch } from "@/lib/services/linkedin-sheets";
import { getLinkedInClientCache, fetchLinkedInClient, prefetchLinkedInSections } from "@/lib/services/linkedin-client-cache";

interface BatchBreakdown {
    batch: DataBatch;
    totalLeads: number;
    requestsSent: number;
    connectedLeads: number;
    notConnectedLeads: number;
    repliedLeads: number;
    conversations: number;
    messages: number;
}

interface AccountBreakdown {
    accountId: string;
    name: string;
    color: string;
    totalLeads: number;
    requestsSent: number;
    connectedLeads: number;
    notConnectedLeads: number;
    repliedLeads: number;
    conversations: number;
    messages: number;
    quota: {
        dailyCap: number;
        sentCount: number;
        remaining: number;
    };
}

interface LinkedInReply {
    personId: string;
    fullName: string;
    companyName: string;
    accountId: string;
    accountName: string;
    batch: DataBatch;
    replyText: string;
    lastActionSentAt: string;
}

interface DashboardStats {
    totalLeads: number;
    connectedLeads: number;
    notConnectedLeads: number;
    repliedLeads: number;
    totalMessages: number;
    uniqueConversations: number;
    quota: {
        dailyCap: number;
        sentCount: number;
        remaining: number;
    };
    requestsSent: number;
    accountBreakdown: AccountBreakdown[];
    batchBreakdown: BatchBreakdown[];
    replies: LinkedInReply[];
}

export default function LinkedInDashboardPage() {
    const router = useRouter();
    const { dateRange, setDateRange, fromIso, toIso } = useCampaignDateRange();
    const [batchFilter, setBatchFilter] = useState<DataBatch[]>([]);
    const toggleBatchFilter = (b: DataBatch) =>
        setBatchFilter(prev => prev.includes(b) ? prev.filter(x => x !== b) : [...prev, b]);
    const qs = useMemo(() => {
        const params = new URLSearchParams();
        if (fromIso) params.set('from', fromIso);
        if (toIso) params.set('to', toIso);
        if (batchFilter.length > 0) params.set('batch', batchFilter.join(','));
        return params.toString();
    }, [fromIso, toIso, batchFilter]);

    const cacheKey = `/api/linkedin/dashboard${qs ? `?${qs}` : ''}`;
    const [stats, setStats] = useState<DashboardStats | null>(() => getLinkedInClientCache<DashboardStats>(cacheKey));
    const [loading, setLoading] = useState(() => !getLinkedInClientCache<DashboardStats>(cacheKey));
    const [refreshing, setRefreshing] = useState(false);
    const [repliesPage, setRepliesPage] = useState(1);
    const repliesPerPage = 10;

    const fetchData = async (force = false) => {
        const cached = getLinkedInClientCache<DashboardStats>(cacheKey);
        if (force) {
            setRefreshing(true);
        } else if (!cached) {
            setLoading(true);
        }

        try {
            const json = await fetchLinkedInClient<DashboardStats>(cacheKey, force);
            setStats(json);
            setRepliesPage(1);
        } catch (err) {
            console.error("Failed to fetch LinkedIn dashboard stats:", err);
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    };

    useEffect(() => {
        fetchData(false);
    }, [cacheKey]);

    useEffect(() => {
        prefetchLinkedInSections();
    }, []);

    const totalRepliesPages = Math.ceil((stats?.replies.length ?? 0) / repliesPerPage) || 1;
    const paginatedReplies = (stats?.replies ?? []).slice((repliesPage - 1) * repliesPerPage, repliesPage * repliesPerPage);

    const connectionRate = stats && stats.requestsSent > 0
        ? ((stats.connectedLeads / stats.requestsSent) * 100).toFixed(1)
        : "0.0";

    const quotaUsedPct = stats && stats.quota.dailyCap > 0
        ? Math.min((stats.quota.sentCount / stats.quota.dailyCap) * 100, 100)
        : 0;

    // Full-page loader only on first load; switching batch keeps the page (and selector) on screen.
    if (loading && !stats) return <SPLoader />;

    return (
        <div className="space-y-8 pb-10 pt-6 relative min-h-[500px] px-6">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-6 mb-2">
                <div>
                    <h1 className="text-2xl font-bold text-slate-900 tracking-tight">LinkedIn Outreach Center</h1>
                    <p className="text-sm text-slate-500 mt-1">
                        Connection requests, conversations and daily quota
                    </p>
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
                    <Button variant="outline" size="sm" onClick={() => fetchData(true)} disabled={refreshing} className="gap-2 h-10 px-4">
                        <RefreshCw className={cn("h-4 w-4", refreshing && "animate-spin")} /> {refreshing ? "Refreshing..." : "Refresh"}
                    </Button>
                </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-4">
                <MetricCard
                    title="Total Leads"
                    value={stats?.totalLeads ?? "..."}
                    subtitle={stats ? `${stats.requestsSent} requests sent out of ${stats.totalLeads}` : undefined}
                    icon={<Users className="h-5 w-5" />}
                    iconBg="bg-indigo-50 text-indigo-600"
                    onClick={() => router.push('/dashboard/linkedin/leads')}
                />
                <MetricCard
                    title="Accepted / Connected"
                    value={stats?.connectedLeads ?? "..."}
                    icon={<CheckCircle2 className="h-5 w-5" />}
                    iconBg="bg-emerald-50 text-emerald-600"
                    onClick={() => router.push('/dashboard/linkedin/leads')}
                />
                <MetricCard
                    title="Not Connected"
                    value={stats?.notConnectedLeads ?? "..."}
                    icon={<XCircle className="h-5 w-5" />}
                    iconBg="bg-rose-50 text-rose-600"
                    onClick={() => router.push('/dashboard/linkedin/leads')}
                />
                <MetricCard
                    title="Replied"
                    value={stats?.repliedLeads ?? "..."}
                    icon={<Reply className="h-5 w-5" />}
                    iconBg="bg-cyan-50 text-cyan-600"
                    onClick={() => document.getElementById('linkedin-replies')?.scrollIntoView({ behavior: 'smooth' })}
                />
                <MetricCard
                    title="Connection Rate"
                    value={`${connectionRate}%`}
                    subtitle={stats ? `${stats.connectedLeads} of ${stats.requestsSent} requests sent` : undefined}
                    icon={<Percent className="h-5 w-5" />}
                    iconBg="bg-violet-50 text-violet-600"
                />
                <MetricCard
                    title="Conversations"
                    value={stats?.uniqueConversations ?? "..."}
                    icon={<MessageCircle className="h-5 w-5" />}
                    iconBg="bg-blue-50 text-blue-600"
                    onClick={() => router.push('/dashboard/linkedin/chat')}
                />
            </div>

            <Card className="bg-white border-border shadow-sm">
                <CardContent className="p-6">
                    <div className="flex items-center justify-between mb-5">
                        <div>
                            <h3 className="text-base font-bold text-slate-900">Connection Status Breakdown</h3>
                            <p className="text-xs text-slate-500 mt-0.5">Based on Status &amp; Connection Status columns from the Leads sheet</p>
                        </div>
                        <CheckCircle2 className="h-4 w-4 text-slate-400" />
                    </div>
                    <div className="h-3 bg-slate-100 rounded-full overflow-hidden flex">
                        <div
                            className="h-full bg-emerald-500 transition-all duration-500"
                            style={{ width: `${connectionRate}%` }}
                        />
                        <div
                            className="h-full bg-rose-400 transition-all duration-500"
                            style={{ width: `${(100 - parseFloat(connectionRate)).toFixed(1)}%` }}
                        />
                    </div>
                    <div className="flex items-center gap-4 mt-2 text-[11px] font-semibold text-slate-500">
                        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-blue-500" /> Requests Sent ({stats?.requestsSent ?? 0} of {stats?.totalLeads ?? 0})</span>
                        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> Accepted / Connected ({stats?.connectedLeads ?? 0})</span>
                        <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-rose-400" /> Not Connected ({stats?.notConnectedLeads ?? 0})</span>
                    </div>
                </CardContent>
            </Card>

            <Card className="bg-white border-border shadow-sm">
                <CardContent className="p-6">
                    <div className="flex items-center justify-between mb-5">
                        <div>
                            <h3 className="text-base font-bold text-slate-900">Data by Batch</h3>
                            <p className="text-xs text-slate-500 mt-0.5">Old, New, New 1 and US Ecom batch performance breakdown</p>
                        </div>
                        <Users className="h-4 w-4 text-slate-400" />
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
                                {(stats?.batchBreakdown ?? []).map(row => (
                                    <tr key={row.batch} className={cn("transition-colors", batchColorClasses(row.batch).split(' ')[0])}>
                                        <td className="px-3 py-2.5"><LinkedInBatchBadge batch={row.batch} /></td>
                                        <td className="px-3 py-2.5 text-center font-bold text-slate-700">{row.totalLeads}</td>
                                        <td className="px-3 py-2.5 text-center font-bold text-blue-700">{row.requestsSent}</td>
                                        <td className="px-3 py-2.5 text-center font-bold text-emerald-700">{row.connectedLeads}</td>
                                        <td className="px-3 py-2.5 text-center font-bold text-rose-600">{row.notConnectedLeads}</td>
                                        <td className="px-3 py-2.5 text-center font-bold text-cyan-700">{row.repliedLeads}</td>
                                        <td className="px-3 py-2.5 text-center text-slate-600">{row.conversations}</td>
                                        <td className="px-3 py-2.5 text-center text-slate-600">{row.messages}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </CardContent>
            </Card>

            <Card className="bg-white border-border shadow-sm">
                <CardContent className="p-6">
                    <div className="flex items-center justify-between mb-5">
                        <div>
                            <h3 className="text-base font-bold text-slate-900">Bifurcation by Account</h3>
                            <p className="text-xs text-slate-500 mt-0.5">Leads, connections, conversations &amp; quota per LinkedIn sender account</p>
                        </div>
                        <Users className="h-4 w-4 text-slate-400" />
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
                                    <th className="px-3 py-2.5 text-center">Remaining</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {(stats?.accountBreakdown ?? []).map(row => (
                                    <tr key={row.accountId} className={cn("transition-colors", accountColorClasses(row.color).split(' ')[0])}>
                                        <td className="px-3 py-2.5"><LinkedInAccountBadge accountId={row.accountId} /></td>
                                        <td className="px-3 py-2.5 text-center font-bold text-slate-700">{row.totalLeads}</td>
                                        <td className="px-3 py-2.5 text-center font-bold text-blue-700">{row.requestsSent}</td>
                                        <td className="px-3 py-2.5 text-center font-bold text-emerald-700">{row.connectedLeads}</td>
                                        <td className="px-3 py-2.5 text-center font-bold text-rose-600">{row.notConnectedLeads}</td>
                                        <td className="px-3 py-2.5 text-center font-bold text-cyan-700">{row.repliedLeads}</td>
                                        <td className="px-3 py-2.5 text-center text-slate-600">{row.conversations}</td>
                                        <td className="px-3 py-2.5 text-center text-slate-600">{row.messages}</td>
                                        <td className="px-3 py-2.5 text-center text-slate-600">{row.quota.dailyCap}</td>
                                        <td className="px-3 py-2.5 text-center text-slate-600">{row.quota.sentCount}</td>
                                        <td className="px-3 py-2.5 text-center font-bold text-slate-900">{row.quota.remaining}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </CardContent>
            </Card>

            <Card id="linkedin-replies" className="bg-white border-border shadow-sm scroll-mt-6">
                <CardContent className="p-6">
                    <div className="flex items-center justify-between mb-5">
                        <div>
                            <h3 className="text-base font-bold text-slate-900">Replies</h3>
                            <p className="text-xs text-slate-500 mt-0.5">Actual reply content, from the Reply Text column in the Leads sheet</p>
                        </div>
                        <Reply className="h-4 w-4 text-slate-400" />
                    </div>
                    {(!stats || stats.replies.length === 0) ? (
                        <p className="text-sm text-slate-400 py-6 text-center">
                            {loading ? "Loading..." : "No replies yet"}
                        </p>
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

            <Card className="bg-white border-border shadow-sm">
                <CardContent className="p-6">
                    <div className="flex items-center justify-between mb-5">
                        <div>
                            <h3 className="text-base font-bold text-slate-900">Daily Quota</h3>
                            <p className="text-xs text-slate-500 mt-0.5">Across all connected LinkedIn accounts, from the Quota Tracker sheet</p>
                        </div>
                        <Gauge className="h-4 w-4 text-slate-400" />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-5">
                        <StatBox label="Daily Cap" value={stats?.quota.dailyCap ?? 0} />
                        <StatBox label="Sent Today" value={stats?.quota.sentCount ?? 0} />
                        <StatBox label="Remaining" value={stats?.quota.remaining ?? 0} />
                    </div>
                    <div className="h-3 bg-slate-100 rounded-full overflow-hidden">
                        <div
                            className={cn(
                                "h-full rounded-full transition-all duration-500",
                                quotaUsedPct >= 90 ? "bg-rose-500" : quotaUsedPct >= 60 ? "bg-amber-500" : "bg-emerald-500"
                            )}
                            style={{ width: `${quotaUsedPct}%` }}
                        />
                    </div>
                    <p className="text-[11px] text-slate-400 mt-2">{quotaUsedPct.toFixed(0)}% of daily cap used</p>
                </CardContent>
            </Card>

            <Card className="bg-white border-border shadow-sm">
                <CardContent className="p-6">
                    <div className="flex items-center justify-between mb-5">
                        <div>
                            <h3 className="text-base font-bold text-slate-900">Message Activity</h3>
                            <p className="text-xs text-slate-500 mt-0.5">From the Conversations sheet</p>
                        </div>
                        <Send className="h-4 w-4 text-slate-400" />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <StatBox label="Total Messages" value={stats?.totalMessages ?? 0} />
                        <StatBox label="Unique Conversations" value={stats?.uniqueConversations ?? 0} />
                    </div>
                </CardContent>
            </Card>
        </div>
    );
}

function MetricCard({ title, value, icon, iconBg, onClick, subtitle }: {
    title: string; value: number | string;
    icon: React.ReactNode; iconBg: string; onClick?: () => void;
    subtitle?: string;
}) {
    return (
        <Card
            className={cn("border-border bg-white shadow-sm transition-all", onClick && "cursor-pointer hover:shadow-md")}
            onClick={onClick}
        >
            <CardContent className="p-4 flex items-center justify-between">
                <div className="flex-1 min-w-0">
                    <h3 className="text-xl font-bold text-slate-900">{value}</h3>
                    <p className="text-xs font-semibold text-slate-600 mt-0.5">{title}</p>
                    {subtitle && <p className="text-[11px] text-slate-500 mt-1 font-medium">{subtitle}</p>}
                </div>
                <div className={cn("p-2.5 rounded-xl shrink-0", iconBg)}>
                    {icon}
                </div>
            </CardContent>
        </Card>
    );
}

function StatBox({ label, value }: { label: string; value: number | string }) {
    return (
        <div className="p-3 bg-slate-50 rounded-lg border border-border text-center">
            <p className="text-lg font-bold text-slate-900">{value}</p>
            <p className="text-[10px] font-bold text-slate-500 uppercase mt-0.5">{label}</p>
        </div>
    );
}
