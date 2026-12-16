"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
    Search, ChevronLeft, ChevronRight, RefreshCw, Mail, Send, Reply, UserMinus, AlertCircle, X,
} from "lucide-react";
import { useState, useEffect, useCallback, useRef, Suspense } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
    DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import {
    Dialog, DialogContent, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { SPLoader } from "@/components/sp-loader";
import {
    CampaignLabel,
    InstantlyStatusBadge,
    ReplySentimentBadge,
    REPLY_SENTIMENT_OPTIONS,
    campaignColorClasses,
} from "@/components/dashboard/campaign-badge";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { useCampaignDateRange } from "@/context/CampaignDateContext";
import {
    campaignColor,
    type OutreachLead, type OutreachLeadListItem, type ChannelStats,
} from "@/lib/services/campaigns";

function statusBadgeClass(status: string | null | undefined) {
    const s = (status || '').toLowerCase();
    if (s.includes('unsubscribed') || s.includes('not_interested')) return 'bg-rose-50 text-rose-700 border-rose-200';
    if (s.includes('bounced')) return 'bg-amber-50 text-amber-700 border-amber-200';
    if (s.includes('synced') || s.includes('sent')) return 'bg-blue-50 text-blue-700 border-blue-200';
    return 'bg-slate-100 text-slate-500 border-slate-200';
}

function useDebouncedValue<T>(value: T, delayMs: number): T {
    const [debounced, setDebounced] = useState(value);
    useEffect(() => {
        const t = setTimeout(() => setDebounced(value), delayMs);
        return () => clearTimeout(t);
    }, [value, delayMs]);
    return debounced;
}

const LEADS_PER_PAGE = 15;

function formatDay(iso: string | null | undefined) {
    return iso ? new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : "—";
}

function CampaignEmailInner() {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const { dateRange, setDateRange, fromIso, toIso } = useCampaignDateRange();
    const [leads, setLeads] = useState<OutreachLeadListItem[]>([]);
    const [totalCount, setTotalCount] = useState(0);
    const [stats, setStats] = useState<ChannelStats | null>(null);
    const [campaignOptions, setCampaignOptions] = useState<{
        id: string;
        name: string;
        alias?: string | null;
        instantlyStatus?: string | null;
        instantlyCampaignId?: string | null;
    }[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchInput, setSearchInput] = useState("");
    const searchQuery = useDebouncedValue(searchInput, 350);
    const [currentPage, setCurrentPage] = useState(1);
    const [campaignFilter, setCampaignFilter] = useState<string[]>([]);
    const [statusFilter, setStatusFilter] = useState<string[]>([]);
    const [leadSentimentFilter, setLeadSentimentFilter] = useState<string>("all");
    const [leadSortField, setLeadSortField] = useState<string>("last_contacted_desc");
    const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
    const handledDeepLinkRef = useRef<string | null>(null);

    const fetchLeads = useCallback(async () => {
        setLoading(true);
        try {
            const params = new URLSearchParams();
            params.set('page', String(currentPage));
            params.set('pageSize', String(LEADS_PER_PAGE));
            params.set('channel', 'email');
            if (searchQuery) params.set('search', searchQuery);
            if (leadSentimentFilter && leadSentimentFilter !== 'all') params.set('replySentiment', leadSentimentFilter);
            if (leadSortField && leadSortField !== 'last_contacted_desc') params.set('sortBy', leadSortField);
            if (fromIso) params.set('from', fromIso);
            if (toIso) params.set('to', toIso);
            campaignFilter.forEach(id => params.append('campaignId', id));
            statusFilter.forEach(s => params.append('status', s));

            const res = await fetch(`/api/campaigns/leads?${params.toString()}`);
            if (!res.ok) throw new Error("Failed to fetch");
            const json = await res.json();
            setLeads(json.data || []);
            setTotalCount(json.totalCount || 0);
        } catch (err) {
            console.error("Failed to fetch campaign email data:", err);
        } finally {
            setLoading(false);
        }
    }, [currentPage, searchQuery, campaignFilter, statusFilter, leadSentimentFilter, leadSortField, fromIso, toIso]);

    useEffect(() => { fetchLeads(); }, [fetchLeads]);

    const deepLinkLeadId = searchParams.get("leadId")?.trim() || "";
    const deepLinkEmail = searchParams.get("email")?.trim() || "";

    useEffect(() => {
        if (loading || (!deepLinkLeadId && !deepLinkEmail)) return;
        const deepLinkKey = `${deepLinkLeadId}|${deepLinkEmail}`;
        if (handledDeepLinkRef.current === deepLinkKey) return;
        handledDeepLinkRef.current = deepLinkKey;

        let cancelled = false;
        let completed = false;

        const clearDeepLinkParams = () => {
            const nextParams = new URLSearchParams(searchParams.toString());
            nextParams.delete("leadId");
            nextParams.delete("email");
            const qs = nextParams.toString();
            router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
        };

        const resolveAndOpen = async () => {
            const targetEmail = deepLinkEmail.toLowerCase();
            const inPageMatch = leads.find(
                l =>
                    (deepLinkLeadId && l.id === deepLinkLeadId) ||
                    (targetEmail && l.email?.toLowerCase() === targetEmail)
            );

            let targetId: string | null = inPageMatch?.id || null;

            if (!targetId) {
                try {
                    const lookupParams = new URLSearchParams({ lookup: "true" });
                    if (deepLinkLeadId) lookupParams.set("leadId", deepLinkLeadId);
                    if (deepLinkEmail) lookupParams.set("email", deepLinkEmail);
                    const res = await fetch(`/api/campaigns/leads?${lookupParams.toString()}`);
                    if (res.ok) {
                        const json = await res.json();
                        targetId = json.data?.id || null;
                    }
                } catch (err) {
                    console.error("Failed to lookup deep-linked email lead:", err);
                }
            }

            if (cancelled) return;
            completed = true;

            if (targetId) {
                setSelectedLeadId(targetId);
            }
            clearDeepLinkParams();
        };

        resolveAndOpen();

        return () => {
            cancelled = true;
            if (!completed && handledDeepLinkRef.current === deepLinkKey) {
                handledDeepLinkRef.current = null;
            }
        };
    }, [loading, deepLinkLeadId, deepLinkEmail, leads, pathname, router, searchParams]);

    useEffect(() => {
        const params = new URLSearchParams({ channel: 'email' });
        if (fromIso) params.set('from', fromIso);
        if (toIso) params.set('to', toIso);
        fetch(`/api/campaigns/channel-stats?${params.toString()}`).then(r => r.json()).then(json => {
            setStats(json.stats || null);
            setCampaignOptions(json.campaignOptions || []);
        }).catch(err => console.error("Failed to fetch email channel stats:", err));
    }, [fromIso, toIso]);

    const toggleCampaignFilter = (value: string) => {
        setCampaignFilter(prev => prev.includes(value) ? prev.filter(v => v !== value) : [...prev, value]);
    };
    const toggleStatusFilter = (value: string) => {
        setStatusFilter(prev => prev.includes(value) ? prev.filter(v => v !== value) : [...prev, value]);
    };

    const hasActiveFilters = campaignFilter.length > 0 || statusFilter.length > 0 || !!searchInput || leadSentimentFilter !== 'all' || leadSortField !== 'last_contacted_desc';
    const resetFilters = () => {
        setCampaignFilter([]);
        setStatusFilter([]);
        setSearchInput("");
        setLeadSentimentFilter("all");
        setLeadSortField("last_contacted_desc");
    };

    useEffect(() => { setCurrentPage(1); }, [searchQuery, campaignFilter, statusFilter, leadSentimentFilter, leadSortField, fromIso, toIso]);

    const totalPages = Math.ceil(totalCount / LEADS_PER_PAGE) || 1;

    useEffect(() => {
        if (loading) {
            const main = document.querySelector('main');
            if (main) main.scrollTop = 0;
        }
    }, [loading]);

    return (
        <div className={`flex flex-col p-1 sm:p-4 space-y-3 relative ${loading ? 'h-[calc(100dvh-5rem)] overflow-hidden' : 'min-h-[calc(100dvh-5rem)] lg:h-full lg:overflow-hidden'}`}>
            {loading && <SPLoader />}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 shrink-0">
                <div>
                    <h1 className="text-lg font-bold text-slate-900 tracking-tight">Campaign Emails</h1>
                    <p className="text-slate-500 text-xs">Email sequence activity across all campaigns</p>
                </div>
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                    <div className="flex-1 sm:flex-initial min-w-[190px]">
                        <DateRangePicker value={dateRange} onUpdate={({ range, label }) => setDateRange(range, label)} />
                    </div>
                    <Button variant="outline" size="sm" className="h-10 sm:h-8 gap-1.5 text-xs shrink-0" onClick={fetchLeads}>
                        <RefreshCw className="h-3 w-3" /> Refresh
                    </Button>
                </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 shrink-0">
                <StatBox label="Enrolled" value={stats?.enrolled ?? 0} icon={Mail} color="indigo" />
                <StatBox label="Sent" value={stats?.emailSent ?? 0} icon={Send} color="blue" />
                <StatBox label="Replied" value={stats?.emailReplied ?? 0} icon={Reply} color="cyan" />
                <StatBox label="Unsubscribed" value={stats?.unsubscribed ?? 0} icon={UserMinus} color="rose" />
                <StatBox label="Bounced" value={stats?.bounced ?? 0} icon={AlertCircle} color="amber" />
            </div>

            {stats && stats.emailSent === 0 && stats.lastSentAt && (
                <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 shrink-0">
                    No emails were sent in this date range. The last send was on {formatDay(stats.lastSentAt)}. Widen the date filter to include it.
                </p>
            )}

            {campaignOptions.some(opt => opt.instantlyStatus !== null && opt.instantlyStatus !== undefined) && (
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider shrink-0 mr-1">
                        Instantly Status:
                    </span>
                    {campaignOptions.map(opt => {
                        const isSelected = campaignFilter.includes(opt.id);
                        return (
                            <button
                                key={opt.id}
                                type="button"
                                onClick={() => toggleCampaignFilter(opt.id)}
                                className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[11px] transition-colors shrink-0 ${
                                    isSelected
                                        ? "bg-blue-50 border-blue-300 text-blue-800"
                                        : "bg-white border-border text-slate-700 hover:bg-slate-50"
                                }`}
                                title={`${opt.alias ? `${opt.alias} — ` : ""}${opt.name}`}
                            >
                                <span className="font-semibold">
                                    {opt.alias ? `${opt.alias} · #${opt.id}` : `#${opt.id}`}
                                </span>
                                <InstantlyStatusBadge status={opt.instantlyStatus} compact />
                            </button>
                        );
                    })}
                </div>
            )}

            <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <div className="relative w-full sm:w-auto sm:flex-1 sm:min-w-[200px]">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <Input className="pl-8 h-8 text-sm bg-white border-border" placeholder="Search by name, email, company..." value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
                </div>

                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="outline" size="sm" className={`h-8 gap-1.5 text-xs font-bold ${campaignFilter.length > 0 ? 'bg-blue-50 border-blue-200 text-blue-700' : ''}`}>
                            {campaignFilter.length > 0 ? `Campaign (${campaignFilter.length})` : 'Campaign'}
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-[calc(100vw-2rem)] sm:w-[370px] max-h-80 overflow-y-auto">
                        {campaignOptions.map(opt => (
                            <DropdownMenuItem key={opt.id} onClick={() => toggleCampaignFilter(opt.id)} className="flex items-center justify-between gap-2.5">
                                <div className="flex flex-col min-w-0 flex-1">
                                    <span className="truncate font-medium">{opt.alias || opt.name}</span>
                                    {opt.alias && <span className="text-[10px] text-slate-400 truncate">{opt.name}</span>}
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                    <InstantlyStatusBadge status={opt.instantlyStatus} compact />
                                    {campaignFilter.includes(opt.id) && <span>✓</span>}
                                </div>
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuContent>
                </DropdownMenu>

                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="outline" size="sm" className={`h-8 gap-1.5 text-xs font-bold ${statusFilter.length > 0 ? 'bg-blue-50 border-blue-200 text-blue-700' : ''}`}>
                            {statusFilter.length > 0 ? `Status (${statusFilter.length})` : 'Status'}
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-44">
                        {['Sent', 'Not Sent', 'Replied', 'Unsubscribed', 'Bounced'].map(opt => (
                            <DropdownMenuItem key={opt} onClick={() => toggleStatusFilter(opt)}>
                                {opt} {statusFilter.includes(opt) && "✓"}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuContent>
                </DropdownMenu>

                <Select value={leadSentimentFilter} onValueChange={setLeadSentimentFilter}>
                    <SelectTrigger className={`h-8 w-[180px] text-xs font-bold bg-white ${leadSentimentFilter !== 'all' ? 'border-emerald-300 bg-emerald-50/50 text-emerald-800' : 'border-border text-slate-700'}`}>
                        <SelectValue placeholder="All Sentiments" />
                    </SelectTrigger>
                    <SelectContent>
                        {REPLY_SENTIMENT_OPTIONS.map(opt => (
                            <SelectItem key={opt.value} value={opt.value} className="text-xs">
                                {opt.label}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>

                <Select value={leadSortField} onValueChange={setLeadSortField}>
                    <SelectTrigger className="h-8 w-[185px] text-xs font-bold bg-white border-border text-slate-700">
                        <SelectValue placeholder="Sort by" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="last_contacted_desc" className="text-xs">Recent Activity</SelectItem>
                        <SelectItem value="reply_sentiment_priority" className="text-xs">Sentiment (Priority)</SelectItem>
                        <SelectItem value="reply_sentiment_asc" className="text-xs">Sentiment (A → Z)</SelectItem>
                        <SelectItem value="reply_sentiment_desc" className="text-xs">Sentiment (Z → A)</SelectItem>
                    </SelectContent>
                </Select>

                {hasActiveFilters && (
                    <Button variant="ghost" size="sm" onClick={resetFilters} className="h-8 gap-1 text-xs font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-2">
                        <X className="h-3 w-3" /> Reset
                    </Button>
                )}
            </div>

            <Card className="border-border overflow-hidden shadow-sm flex-1 flex flex-col min-h-[360px] lg:min-h-0">
                <CardContent className="p-0 flex-1 flex flex-col min-h-0">
                    <div className="overflow-auto flex-1 min-h-0">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase sticky top-0 z-10">
                                <tr className="border-b border-border">
                                    <th className="px-3 py-2.5">Campaign</th>
                                    <th className="px-3 py-2.5">Full Name</th>
                                    <th className="px-3 py-2.5">Email</th>
                                    <th className="px-3 py-2.5">Company</th>
                                    <th className="px-3 py-2.5 text-center">Sequence Progress</th>
                                    <th className="px-3 py-2.5">Last Subject</th>
                                    <th className="px-3 py-2.5">Last Sent</th>
                                    <th className="px-3 py-2.5 text-center">Replied</th>
                                    <th className="px-3 py-2.5">Last Reply</th>
                                    <th className="px-3 py-2.5">Reply Sentiment</th>
                                    <th className="px-3 py-2.5 text-center">Unsubscribed</th>
                                    <th className="px-3 py-2.5 text-center">Bounced</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {!loading && leads.length === 0 ? (
                                    <tr><td colSpan={12} className="px-3 py-12 text-center text-slate-400 text-sm">No leads found.</td></tr>
                                ) : (
                                    leads.map((lead) => {
                                        const color = campaignColor(lead.campaignId);
                                        return (
                                            <tr
                                                key={lead.id}
                                                className={`transition-colors cursor-pointer hover:brightness-95 ${campaignColorClasses(color).split(' ')[0]}`}
                                                onClick={() => setSelectedLeadId(lead.id)}
                                            >
                                                <td className="px-3 py-2">
                                                    <CampaignLabel
                                                        campaignId={lead.campaignId}
                                                        campaignName={lead.campaignName}
                                                        alias={lead.campaignAlias ?? lead.assignedLead}
                                                        compact
                                                    />
                                                </td>
                                                <td className="px-3 py-2 font-semibold text-slate-900 text-xs whitespace-nowrap">{lead.fullName}</td>
                                                <td className="px-3 py-2 text-slate-500 text-[11px] whitespace-nowrap">{lead.email || "—"}</td>
                                                <td className="px-3 py-2 text-slate-600 text-[11px] max-w-[160px] truncate">{lead.companyName || "—"}</td>
                                                <td className="px-3 py-2">
                                                    <div className="flex items-center gap-2 justify-center">
                                                        <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                                                            <div className="h-full bg-blue-500 rounded-full" style={{ width: `${(lead.emailSentCount / 10) * 100}%` }} />
                                                        </div>
                                                        <span className="text-[11px] font-bold text-slate-600">{lead.emailSentCount}/10</span>
                                                    </div>
                                                </td>
                                                <td className="px-3 py-2 text-slate-500 text-[11px] max-w-[220px] truncate">{lead.lastEmailSubject || "—"}</td>
                                                <td className="px-3 py-2 text-slate-500 text-[11px] whitespace-nowrap">{formatDay(lead.lastEmailSentAt)}</td>
                                                <td className="px-3 py-2 text-center">
                                                    {lead.emailReplied ? <Badge className="bg-cyan-100 text-cyan-700 hover:bg-cyan-100 border-none text-[9px] font-bold">YES ({lead.emailReplyCount})</Badge> : <span className="text-slate-300 text-[10px]">—</span>}
                                                </td>
                                                <td className="px-3 py-2 text-slate-600 text-[11px] max-w-[200px] truncate" title={lead.lastEmailReply || undefined}>{lead.lastEmailReply || "—"}</td>
                                                <td className="px-3 py-2">
                                                    <ReplySentimentBadge sentiment={lead.replySentiment} showNone />
                                                </td>
                                                <td className="px-3 py-2 text-center">
                                                    {lead.unsubscribed ? <Badge className="bg-rose-100 text-rose-700 hover:bg-rose-100 border-none text-[9px] font-bold">YES</Badge> : <span className="text-slate-300 text-[10px]">—</span>}
                                                </td>
                                                <td className="px-3 py-2 text-center">
                                                    {lead.bounced ? <Badge className="bg-amber-100 text-amber-700 hover:bg-amber-100 border-none text-[9px] font-bold">YES</Badge> : <span className="text-slate-300 text-[10px]">—</span>}
                                                </td>
                                            </tr>
                                        );
                                    })
                                )}
                            </tbody>
                        </table>
                    </div>
                    <div className="px-3 py-2 border-t border-border bg-slate-50/50 flex items-center justify-between shrink-0">
                        <p className="text-[11px] text-slate-500"><span className="font-bold text-slate-900">{totalCount.toLocaleString()}</span> leads</p>
                        {totalPages > 1 && (
                            <div className="flex items-center gap-1">
                                <Button variant="outline" size="sm" disabled={currentPage === 1} onClick={() => setCurrentPage(p => p - 1)} className="h-7 w-7 p-0"><ChevronLeft className="h-3.5 w-3.5" /></Button>
                                <span className="text-[11px] font-bold text-slate-600 px-2">{currentPage}/{totalPages}</span>
                                <Button variant="outline" size="sm" disabled={currentPage === totalPages} onClick={() => setCurrentPage(p => p + 1)} className="h-7 w-7 p-0"><ChevronRight className="h-3.5 w-3.5" /></Button>
                            </div>
                        )}
                    </div>
                </CardContent>
            </Card>

            <Dialog open={!!selectedLeadId} onOpenChange={(open) => !open && setSelectedLeadId(null)}>
                <DialogContent className="max-w-3xl max-h-[88dvh] overflow-y-auto p-4 sm:p-6">
                    <DialogHeader className="sr-only"><DialogTitle>Email Detail</DialogTitle></DialogHeader>
                    {selectedLeadId && <EmailDetail leadId={selectedLeadId} campaignOptions={campaignOptions} />}
                </DialogContent>
            </Dialog>
        </div>
    );
}

function sanitizeEmailHtml(html: string): string {
    if (!html) return "";
    return html
        .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
        .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, "")
        .replace(/\son\w+=(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "")
        .replace(/href\s*=\s*["']\s*javascript:[^"']*["']/gi, 'href="#"')
        .replace(/<a\b([^>]*?)>/gi, '<a $1 target="_blank" rel="noopener noreferrer" class="text-blue-600 underline">');
}

function EmailDetail({
    leadId,
    campaignOptions,
}: {
    leadId: string;
    campaignOptions: { id: string; instantlyStatus?: string | null }[];
}) {
    const [lead, setLead] = useState<OutreachLead | null>(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        let cancelled = false;
        setLoading(true);
        fetch(`/api/campaigns/leads/${leadId}`)
            .then(r => r.json())
            .then(json => { if (!cancelled) setLead(json.data || null); })
            .catch(err => console.error("Failed to fetch lead detail:", err))
            .finally(() => { if (!cancelled) setLoading(false); });
        return () => { cancelled = true; };
    }, [leadId]);

    if (loading) {
        return <div className="py-16 text-center text-sm text-slate-400">Loading lead…</div>;
    }
    if (!lead) {
        return <div className="py-16 text-center text-sm text-slate-400">Lead not found.</div>;
    }

    const instantlyStatus = campaignOptions.find(opt => String(opt.id) === String(lead.campaignId))?.instantlyStatus;

    const visibleSteps = Array.from({ length: Math.max(lead.emailStepStatuses.length, lead.emailSteps.length) }, (_, idx) => ({
        idx,
        step: lead.emailStepStatuses[idx] || null,
        body: lead.emailSteps[idx] || null,
    })).filter(s => Boolean(s.step || (s.body && s.body.trim())));

    return (
        <div className="space-y-5 sm:space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2 pr-8">
                <div className="min-w-0">
                    <h2 className="text-lg sm:text-xl font-bold text-slate-900 break-words">{lead.fullName}</h2>
                    <p className="text-xs sm:text-sm text-slate-500 break-all">{lead.email}</p>
                </div>
                <div className="flex flex-wrap items-start sm:items-end sm:flex-col gap-1.5">
                    <CampaignLabel
                        campaignId={lead.campaignId}
                        campaignName={lead.campaignName}
                        alias={lead.campaignAlias ?? lead.assignedLead}
                        showUnassigned
                    />
                    <InstantlyStatusBadge status={instantlyStatus} />
                    <ReplySentimentBadge sentiment={lead.replySentiment} />
                </div>
            </div>

            {lead.emailReplies.length > 0 && (
                <div>
                    <h3 className="text-xs font-bold text-slate-400 uppercase mb-2">Replies ({lead.emailReplies.length})</h3>
                    <div className="space-y-2">
                        {lead.emailReplies.map((r, idx) => (
                            <div key={idx} className="rounded-lg border border-cyan-200/80 bg-cyan-50/40 p-3">
                                <div className="flex items-center justify-between mb-1">
                                    <span className="text-xs font-bold text-slate-900">{r.from_name || r.from_email}</span>
                                    <span className="text-[10px] text-slate-400">{r.received_at ? new Date(r.received_at).toLocaleString() : ""}</span>
                                </div>
                                {r.classification && <Badge variant="outline" className="text-[9px] uppercase font-bold mb-1.5 bg-white">{r.classification.replace(/_/g, ' ')}</Badge>}
                                <p className="text-xs text-slate-700 whitespace-pre-wrap leading-relaxed">{r.body}</p>
                            </div>
                        ))}
                    </div>
                </div>
            )}

            <div>
                <h3 className="text-xs font-bold text-slate-400 uppercase mb-2">
                    Sequence Steps {visibleSteps.length > 0 ? `(${visibleSteps.length})` : ""}
                </h3>
                <div className="space-y-3">
                    {visibleSteps.map(({ idx, step, body }) => (
                        <div key={idx} className="rounded-lg bg-slate-50/80 border border-border overflow-hidden">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs px-3 py-2.5 bg-white border-b border-border">
                                <div className="min-w-0">
                                    <span className="font-bold text-slate-800 block truncate">
                                        Step {idx + 1}: {step?.subject || "Outreach Email"}
                                    </span>
                                    {step?.sender && (
                                        <span className="text-[10px] text-slate-400">From: {step.sender}</span>
                                    )}
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    {step?.status && (
                                        <Badge variant="outline" className={`text-[9px] uppercase font-bold ${statusBadgeClass(step.status)}`}>
                                            {step.status}
                                        </Badge>
                                    )}
                                    <span className="text-[11px] text-slate-400">
                                        {step?.sent_at ? new Date(step.sent_at).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ""}
                                    </span>
                                </div>
                            </div>
                            {body && body.trim() && (
                                <div className="p-3 text-xs text-slate-700 leading-relaxed bg-slate-50/50">
                                    {body.includes("<") ? (
                                        <div
                                            dangerouslySetInnerHTML={{ __html: sanitizeEmailHtml(body) }}
                                            className="space-y-1.5 [&_div]:min-h-[0.75rem]"
                                        />
                                    ) : (
                                        <p className="whitespace-pre-wrap">{body}</p>
                                    )}
                                </div>
                            )}
                        </div>
                    ))}
                    {visibleSteps.length === 0 && (
                        <p className="text-xs text-slate-400">
                            {lead.emailReplies.length > 0
                                ? "Reply recorded above; outbound sequence step details were not synced for this historical lead."
                                : "No email steps sent yet."}
                        </p>
                    )}
                </div>
            </div>
        </div>
    );
}

export default function CampaignEmailPage() {
    return (
        <Suspense fallback={<SPLoader />}>
            <CampaignEmailInner />
        </Suspense>
    );
}

function StatBox({ label, value, icon: Icon, color }: { label: string; value: number; icon: any; color: string }) {
    const colorMap: Record<string, string> = {
        indigo: 'bg-indigo-50 text-indigo-600',
        blue: 'bg-blue-50 text-blue-600',
        cyan: 'bg-cyan-50 text-cyan-600',
        rose: 'bg-rose-50 text-rose-600',
        amber: 'bg-amber-50 text-amber-600',
    };
    return (
        <Card className="border-border bg-white shadow-sm">
            <CardContent className="p-3 flex items-center justify-between">
                <div>
                    <p className="text-lg font-bold text-slate-900">{value.toLocaleString()}</p>
                    <p className="text-[10px] font-bold text-slate-500 uppercase">{label}</p>
                </div>
                <div className={`p-2 rounded-lg ${colorMap[color]}`}><Icon className="h-4 w-4" /></div>
            </CardContent>
        </Card>
    );
}
