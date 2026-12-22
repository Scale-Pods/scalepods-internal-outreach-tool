"use client";

import { useState, useEffect, useMemo, useCallback, useRef, Suspense } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Search, Send, Users, MessageSquare, RefreshCw, Filter, X } from "lucide-react";
import { SPLoader } from "@/components/sp-loader";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { CampaignLabel } from "@/components/dashboard/campaign-badge";
import {
    WaCampaignFilter,
    WaChatDialog,
    WaFilterOption,
    WaFilterSection,
    WaMetricCard,
    WaPageHeader,
    WaPagination,
    WaStatusBar,
    WaStatusCell,
    formatWaDate,
    useWaCampaignOptions,
} from "@/components/campaigns/wa-shared";
import type { CampaignWaLead } from "@/lib/services/campaign-whatsapp";
import { getWhatsAppFailureCategory } from "@/lib/whatsapp-failure";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCampaignDateRange } from "@/context/CampaignDateContext";

function last10PhoneDigits(phone?: string | null): string {
    return String(phone || "").replace(/\D/g, "").slice(-10);
}

/** Server-computed totals for the whole date + campaign scope (see getCampaignWaLeads). */
interface WaChatSummary {
    totalLeads: number;
    contactedLeads: number;
    messagesSent: number;
    repliedLeads: number;
    failedLeads: number;
    failedBreakdown: {
        healthy_ecosystem: number;
        undeliverable: number;
        parameter_error: number;
        other: number;
    };
}

interface ChatFilters {
    reply: string[]; // "Replied" | "No Reply"
    failure: string[]; // "failed_all" | failure category keys
}

const EMPTY_FILTERS: ChatFilters = { reply: [], failure: [] };

const FAILURE_OPTIONS: { key: string; label: string }[] = [
    { key: "failed_all", label: "All Failed" },
    { key: "healthy_ecosystem", label: "Healthy Ecosystem (131049)" },
    { key: "undeliverable", label: "Undeliverable (131026)" },
    { key: "parameter_error", label: "Parameter Error" },
    { key: "other", label: "Other Errors" },
];

const LEADS_PER_PAGE = 10;

function CampaignWhatsAppChatInner() {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const { dateRange, setDateRange, fromIso, toIso } = useCampaignDateRange();

    const [leads, setLeads] = useState<CampaignWaLead[]>([]);
    const [summary, setSummary] = useState<WaChatSummary | null>(null);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState("");
    const [currentPage, setCurrentPage] = useState(1);
    const [sortBy, setSortBy] = useState<string>("recent");

    const campaignOptions = useWaCampaignOptions();
    const [selectedCampaigns, setSelectedCampaigns] = useState<string[]>([]);

    const [pendingFilters, setPendingFilters] = useState<ChatFilters>(EMPTY_FILTERS);
    const [activeFilters, setActiveFilters] = useState<ChatFilters>(EMPTY_FILTERS);

    const [selectedLead, setSelectedLead] = useState<CampaignWaLead | null>(null);
    const [dialogOpen, setDialogOpen] = useState(false);
    const handledDeepLinkRef = useRef<string | null>(null);

    const fetchLeads = useCallback(async () => {
        setLoading(true);
        try {
            // Load every page (not just the first 200) so the list and the headline
            // cards cover the whole date/campaign scope, same as the Overview page.
            const PAGE_SIZE = 200;
            const all: CampaignWaLead[] = [];
            let page = 1;
            let totalPagesRemote = 1;
            let firstSummary: WaChatSummary | null = null;
            do {
                const params = new URLSearchParams();
                params.set("page", String(page));
                params.set("pageSize", String(PAGE_SIZE));
                if (fromIso) params.set("from", fromIso);
                if (toIso) params.set("to", toIso);
                selectedCampaigns.forEach(c => params.append("campaignId", c));

                const res = await fetch(`/api/campaigns/whatsapp/leads?${params.toString()}`);
                if (!res.ok) throw new Error("Failed to fetch leads");
                const json = await res.json();
                all.push(...(json.data || []));
                if (page === 1) firstSummary = json.summary || null;
                totalPagesRemote = json.totalPages || 1;
                page++;
            } while (page <= totalPagesRemote && page <= 50);
            setLeads(all);
            setSummary(firstSummary);
        } catch (err) {
            console.error("Failed to fetch WhatsApp chat leads:", err);
        } finally {
            setLoading(false);
        }
    }, [fromIso, toIso, selectedCampaigns]);

    useEffect(() => {
        fetchLeads();
    }, [fetchLeads]);

    const isLeadFailed = (l: CampaignWaLead) =>
        l.isFailed || String(l.whatsappStatus || "").toUpperCase().includes("FAILED");

    // Search + reply status + failure filters, then sort.
    const filteredLeads = useMemo(() => {
        const q = searchQuery.toLowerCase().trim();
        const list = leads.filter(lead => {
            if (q) {
                const matches =
                    lead.fullName.toLowerCase().includes(q) ||
                    (lead.mobileNumber && lead.mobileNumber.toLowerCase().includes(q)) ||
                    (lead.companyName && lead.companyName.toLowerCase().includes(q)) ||
                    (lead.failureReason && lead.failureReason.toLowerCase().includes(q));
                if (!matches) return false;
            }

            if (activeFilters.reply.length > 0) {
                const matchesReply =
                    (activeFilters.reply.includes("Replied") && lead.hasReplied) ||
                    (activeFilters.reply.includes("No Reply") && !lead.hasReplied);
                if (!matchesReply) return false;
            }

            if (activeFilters.failure.length > 0) {
                if (!isLeadFailed(lead)) return false;
                if (!activeFilters.failure.includes("failed_all")) {
                    const cat = lead.failureCategory || getWhatsAppFailureCategory(lead.failureReason);
                    if (!activeFilters.failure.includes(cat)) return false;
                }
            }
            return true;
        });

        const time = (l: CampaignWaLead) => {
            const t = l.lastContactedAt ? new Date(l.lastContactedAt).getTime() : 0;
            return isNaN(t) ? 0 : t;
        };
        if (sortBy === "status_failure") {
            const order = (l: CampaignWaLead) => (isLeadFailed(l) ? 0 : l.hasReplied ? 3 : 2);
            return [...list].sort((a, b) => order(a) - order(b) || time(b) - time(a));
        }
        return [...list].sort((a, b) => time(b) - time(a));
    }, [leads, searchQuery, activeFilters, sortBy]);

    const totalPages = Math.ceil(filteredLeads.length / LEADS_PER_PAGE) || 1;
    const paginatedLeads = useMemo(() => {
        const start = (currentPage - 1) * LEADS_PER_PAGE;
        return filteredLeads.slice(start, start + LEADS_PER_PAGE);
    }, [filteredLeads, currentPage]);

    useEffect(() => {
        setCurrentPage(1);
    }, [searchQuery, activeFilters, sortBy]);

    // Headline numbers: server totals for the whole date/campaign scope (same
    // definitions as the Overview page); local fallback while they load.
    const stats = useMemo(() => {
        if (summary) {
            return {
                total: summary.totalLeads,
                contacted: summary.contactedLeads,
                sentCount: summary.messagesSent,
                repliedCount: summary.repliedLeads,
                failedCount: summary.failedLeads,
                failedBreakdown: summary.failedBreakdown,
            };
        }
        const failedBreakdown = { healthy_ecosystem: 0, undeliverable: 0, parameter_error: 0, other: 0 };
        let sentCount = 0;
        let repliedCount = 0;
        let failedCount = 0;
        let contacted = 0;
        leads.forEach(l => {
            sentCount += l.messagesSentCount;
            if (l.isContacted) contacted++;
            if (l.hasReplied) repliedCount++;
            if (isLeadFailed(l)) {
                failedCount++;
                failedBreakdown[l.failureCategory || getWhatsAppFailureCategory(l.failureReason)]++;
            }
        });
        return { total: leads.length, contacted, sentCount, repliedCount, failedCount, failedBreakdown };
    }, [summary, leads]);

    const responseRate = stats.contacted > 0 ? ((stats.repliedCount / stats.contacted) * 100).toFixed(1) : "0";

    const failureCount = (key: string) =>
        key === "failed_all"
            ? stats.failedCount
            : stats.failedBreakdown[key as keyof typeof stats.failedBreakdown] ?? 0;

    const toggleIn = (field: keyof ChatFilters, value: string) =>
        setPendingFilters(prev => ({
            ...prev,
            [field]: prev[field].includes(value) ? prev[field].filter(v => v !== value) : [...prev[field], value],
        }));

    const hasActiveFilters = activeFilters.reply.length > 0 || activeFilters.failure.length > 0;

    const resetFilters = () => {
        setPendingFilters(EMPTY_FILTERS);
        setActiveFilters(EMPTY_FILTERS);
    };

    const handleDateUpdate = (range: any) => {
        if (range?.range?.from) {
            setDateRange(range.range, range.label);
        } else {
            setDateRange(undefined);
        }
        setCurrentPage(1);
    };

    const toggleCampaign = (id: string) => {
        setSelectedCampaigns(prev => (prev.includes(id) ? prev.filter(c => c !== id) : [...prev, id]));
        setCurrentPage(1);
    };

    const openChat = useCallback((lead: CampaignWaLead) => {
        setSelectedLead(lead);
        setDialogOpen(true);
    }, []);

    // Deep link: ?leadId=... or ?phone=... opens that lead's chat.
    const deepLinkLeadId = searchParams.get("leadId")?.trim() || "";
    const deepLinkPhone = searchParams.get("phone")?.trim() || "";

    useEffect(() => {
        if (loading || (!deepLinkLeadId && !deepLinkPhone)) return;
        const deepLinkKey = `${deepLinkLeadId}|${deepLinkPhone}`;
        if (handledDeepLinkRef.current === deepLinkKey) return;
        handledDeepLinkRef.current = deepLinkKey;

        let cancelled = false;
        let completed = false;

        const clearDeepLinkParams = () => {
            const nextParams = new URLSearchParams(searchParams.toString());
            nextParams.delete("leadId");
            nextParams.delete("phone");
            const qs = nextParams.toString();
            router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
        };

        const resolveAndOpen = async () => {
            const targetDigits = last10PhoneDigits(deepLinkPhone);
            let matched =
                leads.find(l => deepLinkLeadId && l.id === deepLinkLeadId) ||
                (targetDigits.length >= 7
                    ? leads.find(l => last10PhoneDigits(l.mobileNumber) === targetDigits)
                    : undefined) ||
                null;

            if (!matched) {
                try {
                    const lookupParams = new URLSearchParams({ lookup: "true" });
                    if (deepLinkLeadId) lookupParams.set("leadId", deepLinkLeadId);
                    if (deepLinkPhone) lookupParams.set("phone", deepLinkPhone);
                    const res = await fetch(`/api/campaigns/whatsapp/leads?${lookupParams.toString()}`);
                    if (res.ok) {
                        const json = await res.json();
                        matched = json.lead || null;
                    }
                } catch (err) {
                    console.error("Failed to lookup deep-linked WhatsApp lead:", err);
                }
            }

            if (cancelled) return;
            completed = true;

            if (matched) {
                setLeads(prev => (prev.some(l => l.id === matched!.id) ? prev : [matched!, ...prev]));
                openChat(matched);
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
    }, [loading, deepLinkLeadId, deepLinkPhone, leads, openChat, pathname, router, searchParams]);

    useEffect(() => {
        if (loading) {
            const main = document.querySelector("main");
            if (main) main.scrollTop = 0;
        }
    }, [loading]);

    return (
        <div className="space-y-6 pb-10 pt-6 px-1 sm:px-4 md:px-6 relative min-h-[500px]">
            {loading && <SPLoader />}

            <WaPageHeader
                title="Campaign WhatsApp Chats"
                subtitle="Real-time engagement across your campaign leads"
            >
                <WaCampaignFilter
                    options={campaignOptions}
                    selected={selectedCampaigns}
                    onToggle={toggleCampaign}
                    onClear={() => setSelectedCampaigns([])}
                />
                <DateRangePicker value={dateRange} onUpdate={handleDateUpdate} />
                <Button variant="outline" size="sm" onClick={fetchLeads} className="gap-2 h-10 px-4">
                    <RefreshCw className="h-4 w-4" /> Refresh Chat
                </Button>
            </WaPageHeader>

            <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
                {/* Filters */}
                <div className="lg:col-span-1 space-y-4">
                    <Card className="border-border shadow-sm bg-white h-auto">
                        <CardContent className="p-4 space-y-6">
                            <div className="flex items-center justify-between border-b border-border pb-2">
                                <div className="flex items-center gap-2 text-slate-900 font-bold">
                                    <Filter className="h-4 w-4" /> Filters
                                </div>
                                {(hasActiveFilters || selectedCampaigns.length > 0) && (
                                    <button
                                        onClick={() => {
                                            resetFilters();
                                            setSelectedCampaigns([]);
                                        }}
                                        className="text-[10px] text-emerald-600 font-bold hover:underline"
                                    >
                                        RESET
                                    </button>
                                )}
                            </div>

                            <WaFilterSection title="Reply Status">
                                <WaFilterOption
                                    id="wa-chat-replied"
                                    label="Replied"
                                    count={stats.repliedCount}
                                    checked={pendingFilters.reply.includes("Replied")}
                                    onCheckedChange={() => toggleIn("reply", "Replied")}
                                />
                                <WaFilterOption
                                    id="wa-chat-noreply"
                                    label="No Reply"
                                    count={Math.max(stats.total - stats.repliedCount, 0)}
                                    checked={pendingFilters.reply.includes("No Reply")}
                                    onCheckedChange={() => toggleIn("reply", "No Reply")}
                                />
                            </WaFilterSection>

                            <WaFilterSection title="Delivery Failures">
                                {FAILURE_OPTIONS.map(opt => (
                                    <WaFilterOption
                                        key={opt.key}
                                        id={`wa-chat-fail-${opt.key}`}
                                        label={opt.label}
                                        count={failureCount(opt.key)}
                                        checked={pendingFilters.failure.includes(opt.key)}
                                        onCheckedChange={() => toggleIn("failure", opt.key)}
                                    />
                                ))}
                            </WaFilterSection>

                            <Button
                                className="w-full bg-slate-900 hover:bg-slate-800 text-white h-9"
                                size="sm"
                                onClick={() => setActiveFilters(pendingFilters)}
                            >
                                Apply Filters
                            </Button>
                        </CardContent>
                    </Card>
                </div>

                <div className="lg:col-span-3 space-y-4">
                    {/* Metrics + delivery status */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                        <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-4">
                            <WaMetricCard
                                title="Messages Sent"
                                value={loading ? "..." : stats.sentCount.toLocaleString()}
                                desc="Total outgoing pulses"
                                icon={Send}
                            />
                            <WaMetricCard
                                title="Unique Msg Sent"
                                value={loading ? "..." : stats.contacted.toLocaleString()}
                                desc={`Unique leads contacted · ${stats.total.toLocaleString()} in scope`}
                                icon={Users}
                            />
                            <WaMetricCard
                                title="Total Replies"
                                value={loading ? "..." : stats.repliedCount.toLocaleString()}
                                desc={`${responseRate}% Response Rate`}
                                icon={MessageSquare}
                            />
                        </div>
                        <Card className="border-border shadow-sm bg-white">
                            <CardContent className="p-4 space-y-4">
                                <div>
                                    <h3 className="text-sm font-bold text-slate-900">Delivery Status</h3>
                                    <p className="text-xs text-slate-500">Global outbound health</p>
                                </div>
                                <div className="space-y-3">
                                    <WaStatusBar label="Sent" value={stats.sentCount} total={stats.sentCount || 1} color="bg-blue-400" />
                                    <WaStatusBar label="Replied" value={stats.repliedCount} total={stats.sentCount || 1} color="bg-emerald-500" />
                                    <WaStatusBar label="Failed" value={stats.failedCount} total={stats.sentCount || 1} color="bg-rose-500" />
                                </div>
                            </CardContent>
                        </Card>
                    </div>

                    {/* Search + sort */}
                    <div className="flex flex-col sm:flex-row gap-3">
                        <div className="relative flex-1">
                            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
                            <Input
                                className="pl-10 bg-white"
                                placeholder="Search by name, phone or company..."
                                value={searchQuery}
                                onChange={e => setSearchQuery(e.target.value)}
                            />
                            {searchQuery && (
                                <button
                                    onClick={() => setSearchQuery("")}
                                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                                >
                                    <X className="h-4 w-4" />
                                </button>
                            )}
                        </div>
                        <Select value={sortBy} onValueChange={setSortBy}>
                            <SelectTrigger className="h-10 w-full sm:w-[190px] text-xs font-semibold bg-white border-slate-200 text-slate-700">
                                <SelectValue placeholder="Sort by" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="recent" className="text-xs">Most Recent</SelectItem>
                                <SelectItem value="status_failure" className="text-xs">Status / Failure Reason</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    {/* Chats table */}
                    <Card className="border-border shadow-sm bg-white overflow-hidden">
                        {loading ? (
                            <div className="p-10 text-center text-slate-500 flex flex-col items-center gap-2">
                                <RefreshCw className="h-6 w-6 animate-spin text-emerald-500" />
                                Loading real-time chats...
                            </div>
                        ) : filteredLeads.length === 0 ? (
                            <div className="p-10 text-center text-slate-500">No WhatsApp chats found.</div>
                        ) : (
                            <div className="overflow-x-auto">
                                <table className="w-full text-left text-sm">
                                    <thead className="bg-slate-50 text-slate-500 font-bold border-b border-border">
                                        <tr>
                                            <th className="px-4 py-3">Lead</th>
                                            <th className="px-4 py-3">Campaign</th>
                                            <th className="px-4 py-3">Latest Message</th>
                                            <th className="px-4 py-3 text-center">Messages Sent</th>
                                            <th className="px-4 py-3 text-center">Status</th>
                                            <th className="px-4 py-3 text-right">Last Contacted</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-border">
                                        {paginatedLeads.map(lead => {
                                            const latestMsg = lead.timeline[lead.timeline.length - 1];
                                            const last = formatWaDate(lead.lastContactedAt);
                                            return (
                                                <tr
                                                    key={lead.id}
                                                    className="hover:bg-slate-50 transition-colors cursor-pointer group"
                                                    onClick={() => openChat(lead)}
                                                >
                                                    <td className="px-4 py-3">
                                                        <div className="font-bold text-slate-900 group-hover:text-emerald-700">
                                                            {lead.fullName}
                                                        </div>
                                                        <div className="text-xs text-slate-500">{lead.mobileNumber || "-"}</div>
                                                        {lead.companyName && (
                                                            <div className="text-[10px] text-slate-400 truncate max-w-[160px]">
                                                                {lead.companyName}
                                                            </div>
                                                        )}
                                                    </td>
                                                    <td className="px-4 py-3">
                                                        <CampaignLabel
                                                            campaignId={lead.campaignId}
                                                            campaignName={lead.campaignName}
                                                            alias={lead.campaignAlias}
                                                            compact
                                                        />
                                                    </td>
                                                    <td className="px-4 py-3 max-w-[260px]">
                                                        {latestMsg ? (
                                                            <div>
                                                                <span
                                                                    className={`text-[9px] font-bold uppercase tracking-wider ${
                                                                        latestMsg.type === "user" ? "text-blue-600" : "text-emerald-600"
                                                                    }`}
                                                                >
                                                                    {latestMsg.type === "user" ? "Customer:" : "Bot:"}
                                                                </span>
                                                                <p className="text-xs text-slate-600 truncate mt-0.5">
                                                                    {latestMsg.content}
                                                                </p>
                                                            </div>
                                                        ) : (
                                                            <span className="text-slate-300 text-xs">—</span>
                                                        )}
                                                    </td>
                                                    <td className="px-4 py-3 text-center font-bold text-slate-700">
                                                        {lead.messagesSentCount}
                                                    </td>
                                                    <td className="px-4 py-3 text-center">
                                                        <WaStatusCell lead={lead} />
                                                    </td>
                                                    <td className="px-4 py-3 text-right text-slate-500 text-xs text-nowrap">
                                                        {last || <span className="text-slate-300">—</span>}
                                                    </td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}

                        {!loading && filteredLeads.length > 0 && (
                            <WaPagination
                                currentPage={currentPage}
                                totalPages={totalPages}
                                total={filteredLeads.length}
                                pageSize={LEADS_PER_PAGE}
                                onChange={setCurrentPage}
                            />
                        )}
                    </Card>
                </div>
            </div>

            <WaChatDialog open={dialogOpen} onOpenChange={setDialogOpen} lead={selectedLead} />
        </div>
    );
}

export default function CampaignWhatsAppChatPage() {
    return (
        <Suspense fallback={<SPLoader />}>
            <CampaignWhatsAppChatInner />
        </Suspense>
    );
}
