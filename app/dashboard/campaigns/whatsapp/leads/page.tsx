"use client";

import { useState, useEffect, useCallback } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Search, RefreshCw, Filter, X, Sparkles, Flame, Building } from "lucide-react";
import { SPLoader } from "@/components/sp-loader";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { useCampaignDateRange } from "@/context/CampaignDateContext";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CampaignLabel } from "@/components/dashboard/campaign-badge";
import {
    WaCampaignFilter,
    WaChatDialog,
    WaPageHeader,
    WaPagination,
    WaStatusCell,
    formatWaDate,
    useWaCampaignOptions,
} from "@/components/campaigns/wa-shared";
import type { CampaignWaLead } from "@/lib/services/campaign-whatsapp";

const LEADS_PER_PAGE = 15;

const FAILURE_LABELS: Record<string, string> = {
    all: "Failures",
    failed_all: "All Failed",
    healthy_ecosystem: "Healthy Ecosystem (131049)",
    undeliverable: "Undeliverable (131026)",
    parameter_error: "Parameter Error",
    other: "Other Errors",
};

export default function CampaignWhatsAppLeadsPage() {
    const { dateRange, setDateRange, fromIso, toIso } = useCampaignDateRange();

    const [leads, setLeads] = useState<CampaignWaLead[]>([]);
    const [totalCount, setTotalCount] = useState(0);
    const [loading, setLoading] = useState(true);
    const [searchInput, setSearchInput] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [currentPage, setCurrentPage] = useState(1);

    const campaignOptions = useWaCampaignOptions();
    const [selectedCampaigns, setSelectedCampaigns] = useState<string[]>([]);
    const [replyStatus, setReplyStatus] = useState<string>("all"); // 'all' | 'replied' | 'not_replied'
    const [leadTagFilter, setLeadTagFilter] = useState<string>("all"); // 'all' | 'pf' | 'positive'
    const [failureCategoryFilter, setFailureCategoryFilter] = useState<string>("all");
    const [sortBy, setSortBy] = useState<string>("recent");
    const [failedSummary, setFailedSummary] = useState({
        totalFailed: 0,
        healthy_ecosystem: 0,
        undeliverable: 0,
        parameter_error: 0,
        other: 0,
    });

    const [selectedLead, setSelectedLead] = useState<CampaignWaLead | null>(null);
    const [dialogOpen, setDialogOpen] = useState(false);

    // Debounce the search box so each keystroke doesn't hit the API.
    useEffect(() => {
        const t = setTimeout(() => {
            setDebouncedSearch(searchInput.trim());
            setCurrentPage(1);
        }, 300);
        return () => clearTimeout(t);
    }, [searchInput]);

    const fetchLeads = useCallback(async () => {
        setLoading(true);
        try {
            const params = new URLSearchParams();
            params.set("page", String(currentPage));
            params.set("pageSize", String(LEADS_PER_PAGE));
            if (debouncedSearch) params.set("search", debouncedSearch);
            if (replyStatus !== "all") params.set("replyStatus", replyStatus);
            if (leadTagFilter !== "all") params.set("leadStatus", leadTagFilter);
            if (failureCategoryFilter !== "all") params.set("failureCategory", failureCategoryFilter);
            if (sortBy !== "recent") params.set("sortBy", sortBy);
            if (fromIso) params.set("from", fromIso);
            if (toIso) params.set("to", toIso);
            selectedCampaigns.forEach(c => params.append("campaignId", c));

            const res = await fetch(`/api/campaigns/whatsapp/leads?${params.toString()}`);
            if (!res.ok) throw new Error("Failed to fetch leads");
            const json = await res.json();
            setLeads(json.data || []);
            setTotalCount(json.totalCount || 0);
            if (json.failedSummary) setFailedSummary(json.failedSummary);
        } catch (err) {
            console.error("Failed to fetch WhatsApp leads:", err);
        } finally {
            setLoading(false);
        }
    }, [currentPage, debouncedSearch, replyStatus, leadTagFilter, failureCategoryFilter, sortBy, fromIso, toIso, selectedCampaigns]);

    useEffect(() => {
        fetchLeads();
    }, [fetchLeads]);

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

    const resetFilters = () => {
        setSearchInput("");
        setDebouncedSearch("");
        setSelectedCampaigns([]);
        setReplyStatus("all");
        setLeadTagFilter("all");
        setFailureCategoryFilter("all");
        setSortBy("recent");
        setDateRange(undefined);
        setCurrentPage(1);
    };

    const hasActiveFilters =
        !!searchInput ||
        selectedCampaigns.length > 0 ||
        replyStatus !== "all" ||
        leadTagFilter !== "all" ||
        failureCategoryFilter !== "all" ||
        sortBy !== "recent";

    const totalPages = Math.ceil(totalCount / LEADS_PER_PAGE) || 1;

    const openChat = (lead: CampaignWaLead) => {
        setSelectedLead(lead);
        setDialogOpen(true);
    };

    useEffect(() => {
        if (loading) {
            const main = document.querySelector("main");
            if (main) main.scrollTop = 0;
        }
    }, [loading]);

    const filterButton = (active: boolean, activeClass: string) =>
        `h-8 gap-1.5 text-xs font-bold ${active ? activeClass : ""}`;

    return (
        <div className="space-y-4 pb-10 pt-6 px-1 sm:px-4 md:px-6 relative min-h-[500px]">
            {loading && <SPLoader />}

            <WaPageHeader
                title="Campaign WhatsApp Leads"
                subtitle="All campaign leads with WhatsApp activity and response tracking"
            >
                <WaCampaignFilter
                    options={campaignOptions}
                    selected={selectedCampaigns}
                    onToggle={toggleCampaign}
                    onClear={() => {
                        setSelectedCampaigns([]);
                        setCurrentPage(1);
                    }}
                />
                <DateRangePicker value={dateRange} onUpdate={handleDateUpdate} />
            </WaPageHeader>

            {/* Toolbar */}
            <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex-1 min-w-[220px]">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                    <Input
                        className="pl-8 h-8 text-sm bg-white border-border"
                        placeholder="Search by name, phone, email or company..."
                        value={searchInput}
                        onChange={e => setSearchInput(e.target.value)}
                    />
                </div>

                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button
                            variant="outline"
                            size="sm"
                            className={filterButton(replyStatus !== "all", "bg-emerald-50 border-emerald-200 text-emerald-700")}
                        >
                            <Filter className="h-3 w-3" />
                            {replyStatus === "replied" ? "Replied" : replyStatus === "not_replied" ? "No Reply" : "Status"}
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-40">
                        <DropdownMenuItem onClick={() => { setReplyStatus("all"); setCurrentPage(1); }}>
                            All {replyStatus === "all" && "✓"}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => { setReplyStatus("replied"); setCurrentPage(1); }}>
                            Replied {replyStatus === "replied" && "✓"}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => { setReplyStatus("not_replied"); setCurrentPage(1); }}>
                            No Reply {replyStatus === "not_replied" && "✓"}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>

                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button
                            variant="outline"
                            size="sm"
                            className={filterButton(leadTagFilter !== "all", "bg-amber-50 border-amber-200 text-amber-700")}
                        >
                            <Sparkles className="h-3 w-3" />
                            {leadTagFilter === "positive" ? "Positive" : leadTagFilter === "pf" ? "PF" : "Tags"}
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-40">
                        <DropdownMenuItem onClick={() => { setLeadTagFilter("all"); setCurrentPage(1); }}>
                            All Tags {leadTagFilter === "all" && "✓"}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => { setLeadTagFilter("positive"); setCurrentPage(1); }}>
                            Positive {leadTagFilter === "positive" && "✓"}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => { setLeadTagFilter("pf"); setCurrentPage(1); }}>
                            PF {leadTagFilter === "pf" && "✓"}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>

                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button
                            variant="outline"
                            size="sm"
                            className={filterButton(failureCategoryFilter !== "all", "bg-rose-50 border-rose-200 text-rose-700")}
                        >
                            <X className="h-3 w-3" />
                            {FAILURE_LABELS[failureCategoryFilter] || "Failures"}
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-64">
                        {(
                            [
                                ["all", "All (no failure filter)", null],
                                ["failed_all", "All Failed", failedSummary.totalFailed],
                                ["healthy_ecosystem", "Healthy Ecosystem (131049)", failedSummary.healthy_ecosystem],
                                ["undeliverable", "Undeliverable (131026)", failedSummary.undeliverable],
                                ["parameter_error", "Parameter Error", failedSummary.parameter_error],
                                ["other", "Other Errors", failedSummary.other],
                            ] as [string, string, number | null][]
                        ).map(([key, label, count]) => (
                            <DropdownMenuItem
                                key={key}
                                className="flex items-center justify-between"
                                onClick={() => { setFailureCategoryFilter(key); setCurrentPage(1); }}
                            >
                                <span>{label} {failureCategoryFilter === key && "✓"}</span>
                                {count !== null && <span className="text-[10px] font-bold text-slate-400">{count}</span>}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuContent>
                </DropdownMenu>

                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="outline" size="sm" className={filterButton(sortBy !== "recent", "bg-blue-50 border-blue-200 text-blue-700")}>
                            {sortBy === "status_failure" ? "Sort: Status" : "Sort: Recent"}
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-48">
                        <DropdownMenuItem onClick={() => { setSortBy("recent"); setCurrentPage(1); }}>
                            Most Recent {sortBy === "recent" && "✓"}
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => { setSortBy("status_failure"); setCurrentPage(1); }}>
                            Status / Failure Reason {sortBy === "status_failure" && "✓"}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>

                {hasActiveFilters && (
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={resetFilters}
                        className="h-8 gap-1 text-xs font-bold text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-2"
                    >
                        <X className="h-3 w-3" /> Reset
                    </Button>
                )}

                <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={fetchLeads}>
                    <RefreshCw className="h-3 w-3" />
                </Button>
            </div>

            {/* Leads table */}
            <Card className="border-border overflow-hidden shadow-sm">
                <CardContent className="p-0">
                    <div className="overflow-x-auto">
                        <table className="w-full text-left text-sm">
                            <thead className="bg-slate-50 text-slate-500 text-[10px] font-bold uppercase">
                                <tr className="border-b border-border">
                                    <th className="px-3 py-2.5">Name</th>
                                    <th className="px-3 py-2.5">Phone</th>
                                    <th className="px-3 py-2.5">Campaign</th>
                                    <th className="px-3 py-2.5">Company</th>
                                    <th className="px-3 py-2.5 text-center">Messages Sent</th>
                                    <th className="px-3 py-2.5 text-center">Replies</th>
                                    <th className="px-3 py-2.5 text-center">Status</th>
                                    <th className="px-3 py-2.5">Last Reply</th>
                                    <th className="px-3 py-2.5">Tags</th>
                                    <th className="px-3 py-2.5">WhatsApp Last Contacted</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border">
                                {leads.length === 0 ? (
                                    <tr>
                                        <td colSpan={10} className="px-3 py-12 text-center text-slate-400 text-sm">
                                            No leads found.
                                        </td>
                                    </tr>
                                ) : (
                                    leads.map(lead => {
                                        const reply = [...lead.timeline].reverse().find(m => m.type === "user");
                                        const last = formatWaDate(lead.lastContactedAt);
                                        return (
                                            <tr
                                                key={lead.id}
                                                onClick={() => openChat(lead)}
                                                className="hover:bg-slate-50/80 transition-colors cursor-pointer"
                                            >
                                                <td className="px-3 py-2">
                                                    <div className="font-semibold text-slate-900 text-xs">{lead.fullName}</div>
                                                    {lead.email && (
                                                        <div className="text-[10px] text-slate-400 truncate max-w-[150px]">
                                                            {lead.email}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="px-3 py-2 text-slate-500 font-mono text-[11px]">
                                                    {lead.mobileNumber || "-"}
                                                </td>
                                                <td className="px-3 py-2">
                                                    <CampaignLabel
                                                        campaignId={lead.campaignId}
                                                        campaignName={lead.campaignName}
                                                        alias={lead.campaignAlias}
                                                        compact
                                                    />
                                                </td>
                                                <td className="px-3 py-2 text-slate-600 text-xs">
                                                    {lead.companyName ? (
                                                        <div className="flex items-center gap-1 truncate max-w-[150px]">
                                                            <Building className="h-3 w-3 text-slate-400 shrink-0" />
                                                            <span className="truncate">{lead.companyName}</span>
                                                        </div>
                                                    ) : (
                                                        "-"
                                                    )}
                                                </td>
                                                <td className="px-3 py-2 text-center font-bold text-slate-700">
                                                    {lead.messagesSentCount}
                                                </td>
                                                <td className="px-3 py-2 text-center font-bold text-emerald-600">
                                                    {lead.repliesCount}
                                                </td>
                                                <td className="px-3 py-2 text-center">
                                                    <WaStatusCell lead={lead} />
                                                </td>
                                                <td className="px-3 py-2 text-slate-600 text-[11px]">
                                                    <div className="truncate max-w-[180px]" title={reply?.content}>
                                                        {reply?.content || "-"}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-2">
                                                    <div className="flex items-center gap-1">
                                                        {lead.isPositive && (
                                                            <Badge className="bg-amber-100 text-amber-800 border-amber-200 text-[9px] font-bold uppercase gap-0.5">
                                                                <Sparkles className="h-2.5 w-2.5" /> Positive
                                                            </Badge>
                                                        )}
                                                        {lead.isPf && (
                                                            <Badge className="bg-purple-100 text-purple-800 border-purple-200 text-[9px] font-bold uppercase gap-0.5">
                                                                <Flame className="h-2.5 w-2.5" /> PF
                                                            </Badge>
                                                        )}
                                                        {!lead.isPositive && !lead.isPf && (
                                                            <span className="text-[10px] text-slate-300">-</span>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="px-3 py-2 text-slate-400 text-[11px] whitespace-nowrap">
                                                    {last || "—"}
                                                </td>
                                            </tr>
                                        );
                                    })
                                )}
                            </tbody>
                        </table>
                    </div>
                    <WaPagination
                        currentPage={currentPage}
                        totalPages={totalPages}
                        total={totalCount}
                        pageSize={LEADS_PER_PAGE}
                        onChange={setCurrentPage}
                    />
                </CardContent>
            </Card>

            <WaChatDialog open={dialogOpen} onOpenChange={setDialogOpen} lead={selectedLead} />
        </div>
    );
}
