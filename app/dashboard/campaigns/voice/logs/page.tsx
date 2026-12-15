"use client";

import { useState, useEffect, useCallback, useRef, Suspense } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import {
    Mic,
    PhoneCall,
    Search,
    RefreshCw,
    Filter,
    X,
    ChevronLeft,
    ChevronRight,
    Play,
    Calendar,
    Sparkles,
    Building,
    CheckCircle2,
    PhoneOff,
    Download,
    FileSpreadsheet,
    FileText,
    Loader2,
} from "lucide-react";
import { SPLoader } from "@/components/sp-loader";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { CampaignLabel } from "@/components/dashboard/campaign-badge";
import { CallDetailsModal, buildCampaignCallModalData } from "@/components/voice/call-details-modal";
import { formatDuration } from "@/lib/utils";
import type { CampaignVoiceCall } from "@/lib/services/campaign-voice";
import { subDays, startOfDay, endOfDay } from "date-fns";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCampaignDateRange } from "@/context/CampaignDateContext";

const CALLS_PER_PAGE = 15;

function last10PhoneDigits(phone?: string | null): string {
    return String(phone || "").replace(/\D/g, "").slice(-10);
}

// Status filter values: call-pickup states (handled in the service) + the outcome labels
// our call-analysis workflow writes. Keep in sync with WORKFLOW_OUTCOMES in lib/services/campaign-voice.ts.
const PICKUP_STATUS_VALUES = ['picked_up', 'voicemail', 'no_answer', 'busy', 'missed', 'not_picked_up'];
const LEAD_OUTCOME_OPTIONS: { value: string; label: string }[] = [
    { value: "callback requested", label: "Callback Requested" },
    { value: "interested", label: "Interested" },
    { value: "wants pricing", label: "Wants Pricing" },
    { value: "information only", label: "Information Only" },
    { value: "hesitant", label: "Hesitant" },
    { value: "not interested", label: "Not Interested" },
    { value: "do not call", label: "Do Not Call (DND)" },
    { value: "wrong person", label: "Wrong Person" },
    { value: "no response", label: "No Response" },
    { value: "gatekeeper", label: "Gatekeeper" },
    { value: "failed", label: "Failed" },
];
const KNOWN_STATUS_VALUES = ['all', 'convertible', ...PICKUP_STATUS_VALUES, ...LEAD_OUTCOME_OPTIONS.map(o => o.value)];

function parseStatusParam(raw: string | null): string {
    if (!raw) return "all";
    const lower = raw.trim().toLowerCase();
    return lower === "no answer" ? "no_answer" : lower;
}

function CampaignVoiceCallLogsInner() {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const searchParamsKey = searchParams.toString();

    const { dateRange, setDateRange, fromIso, toIso } = useCampaignDateRange();
    const [calls, setCalls] = useState<CampaignVoiceCall[]>([]);
    const [totalCount, setTotalCount] = useState(0);
    const [loading, setLoading] = useState(true);
    const [searchInput, setSearchInput] = useState("");
    const [currentPage, setCurrentPage] = useState(1);

    const [campaignOptions, setCampaignOptions] = useState<{ id: string; name: string; alias?: string | null }[]>([]);
    const [selectedCampaigns, setSelectedCampaigns] = useState<string[]>(() =>
        searchParams.getAll('campaignId').filter(Boolean)
    );
    const [callSlotFilter, setCallSlotFilter] = useState<string>("all"); // 'all' | '1' | '2' | '3'
    const [sentimentFilter, setSentimentFilter] = useState<string>(() =>
        searchParams.get('sentiment')?.trim().toLowerCase() || "all"
    ); // 'all' | 'positive' | 'negative' | 'neutral' | 'unknown'
    const [statusFilter, setStatusFilter] = useState<string>(() =>
        parseStatusParam(searchParams.get('status'))
    ); // 'all' | 'picked_up' | 'voicemail' | 'no_answer' | 'busy' | 'missed' | 'not_picked_up'
    const [directionFilter, setDirectionFilter] = useState<string>("all"); // 'all' | 'inbound' | 'outbound'
    const [sortBy, setSortBy] = useState<string>("newest"); // 'newest' | 'oldest' | 'longest' | 'shortest' | 'highest_cost'

    const [selectedCall, setSelectedCall] = useState<any>(null);
    const [modalOpen, setModalOpen] = useState(false);
    const [exporting, setExporting] = useState<"xlsx" | "csv" | null>(null);
    const [exportError, setExportError] = useState<string | null>(null);

    const fetchSeqRef = useRef(0);
    const abortControllerRef = useRef<AbortController | null>(null);
    const lastSearchParamsKeyRef = useRef(searchParamsKey);
    const handledDeepLinkRef = useRef<string | null>(null);

    const fetchCampaignOptions = useCallback(async () => {
        try {
            const [channelRes, aliasRes] = await Promise.all([
                fetch('/api/campaigns/channel-stats?channel=voice'),
                fetch('/api/campaigns/aliases'),
            ]);
            const merged = new Map<string, { id: string; name: string; alias?: string | null }>();
            if (aliasRes.ok) {
                const aliasJson = await aliasRes.json();
                for (const c of aliasJson.campaigns || []) {
                    const id = String(c.campaignId ?? c.id);
                    merged.set(id, {
                        id,
                        name: c.campaignName || `ScalePods Internal Outreach ${id}`,
                        alias: c.alias || null,
                    });
                }
            }
            if (channelRes.ok) {
                const json = await channelRes.json();
                for (const c of json.campaignOptions || []) {
                    const id = String(c.id || c.campaign_id);
                    const existing = merged.get(id);
                    merged.set(id, {
                        id,
                        name: c.name || c.campaign_name || existing?.name || `ScalePods Internal Outreach ${id}`,
                        alias: c.alias || existing?.alias || null,
                    });
                }
            }
            const sortedOpts = Array.from(merged.values()).sort((a, b) => {
                const na = Number(a.id);
                const nb = Number(b.id);
                if (!isNaN(na) && !isNaN(nb)) return na - nb;
                return a.id.localeCompare(b.id);
            });
            setCampaignOptions(sortedOpts);
        } catch (e) {
            console.error("Failed to fetch campaign options:", e);
        }
    }, []);

    const fetchCalls = useCallback(async () => {
        abortControllerRef.current?.abort();
        const controller = new AbortController();
        abortControllerRef.current = controller;
        const seq = ++fetchSeqRef.current;

        setLoading(true);
        try {
            const params = new URLSearchParams();
            params.set('page', String(currentPage));
            params.set('pageSize', String(CALLS_PER_PAGE));
            if (searchInput.trim()) params.set('search', searchInput.trim());
            if (callSlotFilter !== 'all') params.set('callNumber', callSlotFilter);
            if (sentimentFilter !== 'all') params.set('sentiment', sentimentFilter);
            if (statusFilter !== 'all') params.set('status', statusFilter);
            if (directionFilter !== 'all') params.set('direction', directionFilter);
            if (sortBy && sortBy !== 'newest') params.set('sort', sortBy);
            if (fromIso) params.set('from', fromIso);
            if (toIso) params.set('to', toIso);
            selectedCampaigns.forEach(c => params.append('campaignId', c));

            const res = await fetch(`/api/campaigns/voice/calls?${params.toString()}`, {
                signal: controller.signal,
            });
            if (!res.ok) throw new Error("Failed to fetch calls");
            const json = await res.json();
            if (seq !== fetchSeqRef.current) return;
            setCalls(json.data || []);
            setTotalCount(json.totalCount || 0);
        } catch (err: any) {
            if (err?.name === 'AbortError') return;
            console.error("Failed to fetch Campaign voice calls:", err);
        } finally {
            if (seq === fetchSeqRef.current) {
                setLoading(false);
            }
        }
    }, [currentPage, searchInput, callSlotFilter, sentimentFilter, statusFilter, directionFilter, sortBy, fromIso, toIso, selectedCampaigns]);

    useEffect(() => {
        if (lastSearchParamsKeyRef.current === searchParamsKey) return;
        lastSearchParamsKeyRef.current = searchParamsKey;
        setStatusFilter(parseStatusParam(searchParams.get('status')));
        setSentimentFilter(searchParams.get('sentiment')?.trim().toLowerCase() || 'all');
        const cids = searchParams.getAll('campaignId').filter(Boolean);
        setSelectedCampaigns(cids);
        setCurrentPage(1);
    }, [searchParams, searchParamsKey]);

    useEffect(() => {
        fetchCampaignOptions();
    }, [fetchCampaignOptions]);

    useEffect(() => {
        fetchCalls();
        return () => {
            abortControllerRef.current?.abort();
        };
    }, [fetchCalls]);

    // Exports ALL records matching the current filters/sort (not just the visible page).
    const exportCalls = useCallback(async (format: "xlsx" | "csv") => {
        setExporting(format);
        setExportError(null);
        try {
            const params = new URLSearchParams();
            params.set('format', format);
            if (searchInput.trim()) params.set('search', searchInput.trim());
            if (callSlotFilter !== 'all') params.set('callNumber', callSlotFilter);
            if (sentimentFilter !== 'all') params.set('sentiment', sentimentFilter);
            if (statusFilter !== 'all') params.set('status', statusFilter);
            if (directionFilter !== 'all') params.set('direction', directionFilter);
            if (sortBy && sortBy !== 'newest') params.set('sort', sortBy);
            if (fromIso) params.set('from', fromIso);
            if (toIso) params.set('to', toIso);
            selectedCampaigns.forEach(c => params.append('campaignId', c));

            const res = await fetch(`/api/campaigns/voice/calls/export?${params.toString()}`);
            if (!res.ok) {
                let message = `Export failed (${res.status})`;
                try { message = (await res.json()).error || message; } catch { /* non-JSON error body */ }
                if (res.status === 401) message = "Your session expired. Please log in again.";
                throw new Error(message);
            }
            const blob = await res.blob();
            const disposition = res.headers.get('Content-Disposition') || '';
            const filename = /filename="([^"]+)"/.exec(disposition)?.[1] || `voice-call-logs.${format}`;
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
        } catch (err: any) {
            console.error("Failed to export voice call logs:", err);
            setExportError(err?.message || "Export failed");
        } finally {
            setExporting(null);
        }
    }, [searchInput, callSlotFilter, sentimentFilter, statusFilter, directionFilter, sortBy, fromIso, toIso, selectedCampaigns]);

    const handleDateUpdate = (range: any) => {
        if (range?.range?.from) {
            setDateRange(range.range, range.label);
        } else {
            setDateRange(undefined);
        }
        setCurrentPage(1);
    };

    const toggleCampaign = (id: string) => {
        setSelectedCampaigns(prev =>
            prev.includes(id) ? prev.filter(c => c !== id) : [...prev, id]
        );
        setCurrentPage(1);
    };

    const resetFilters = () => {
        setSearchInput("");
        setSelectedCampaigns([]);
        setCallSlotFilter("all");
        setSentimentFilter("all");
        setStatusFilter("all");
        setDirectionFilter("all");
        setSortBy("newest");
        setDateRange(undefined);
        setCurrentPage(1);
        if (searchParamsKey) {
            lastSearchParamsKeyRef.current = "";
            router.replace(pathname, { scroll: false });
        }
    };

    const hasActiveFilters =
        !!searchInput ||
        selectedCampaigns.length > 0 ||
        callSlotFilter !== "all" ||
        sentimentFilter !== "all" ||
        statusFilter !== "all" ||
        directionFilter !== "all" ||
        sortBy !== "newest";

    const totalPages = Math.ceil(totalCount / CALLS_PER_PAGE) || 1;

    const openCallDetails = useCallback((call: CampaignVoiceCall) => {
        setSelectedCall(buildCampaignCallModalData(call));
        setModalOpen(true);
    }, []);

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
            lastSearchParamsKeyRef.current = qs;
            router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
        };

        const resolveAndOpen = async () => {
            const targetDigits = last10PhoneDigits(deepLinkPhone);
            let matchedCall =
                calls.find(c => deepLinkLeadId && c.leadId === deepLinkLeadId) ||
                (targetDigits.length >= 7
                    ? calls.find(c => last10PhoneDigits(c.phone) === targetDigits)
                    : undefined) ||
                null;

            let fallbackPhone: string | null = null;

            if (!matchedCall) {
                try {
                    const lookupParams = new URLSearchParams({ lookup: "true" });
                    if (deepLinkLeadId) lookupParams.set("leadId", deepLinkLeadId);
                    if (deepLinkPhone) lookupParams.set("phone", deepLinkPhone);
                    const res = await fetch(`/api/campaigns/voice/calls?${lookupParams.toString()}`);
                    if (res.ok) {
                        const json = await res.json();
                        matchedCall = json.call || null;
                        fallbackPhone = json.lead?.phone || null;
                    }
                } catch (err) {
                    console.error("Failed to lookup deep-linked voice call:", err);
                }
            }

            if (cancelled) return;
            completed = true;

            if (matchedCall) {
                openCallDetails(matchedCall);
            } else if (deepLinkPhone || fallbackPhone) {
                setSearchInput(deepLinkPhone || fallbackPhone || "");
                setCurrentPage(1);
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
    }, [loading, deepLinkLeadId, deepLinkPhone, calls, openCallDetails, pathname, router, searchParams]);

    useEffect(() => {
        if (loading) {
            const main = document.querySelector('main');
            if (main) main.scrollTop = 0;
        }
    }, [loading]);

    return (
        <div className={`space-y-6 pb-8 sm:pb-12 pt-4 px-1 sm:px-4 md:px-6 relative ${loading ? 'h-[calc(100dvh-5rem)] overflow-hidden' : 'min-h-[500px]'}`}>
            {loading && <SPLoader />}

            {/* Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-5">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
                        <PhoneCall className="h-5 w-5 sm:h-6 sm:w-6 text-cyan-600 shrink-0" />
                        Campaign Voice Call Logs
                    </h1>
                    <p className="text-xs sm:text-sm text-slate-500 mt-1">
                        Detailed voice history with transcripts, sentiment analysis, notes, and call recordings
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:gap-2.5 w-full md:w-auto">
                    {/* Date Picker */}
                    <DateRangePicker value={dateRange} onUpdate={handleDateUpdate} />

                    <Button variant="outline" size="sm" className="h-9 gap-1.5 text-xs" onClick={fetchCalls}>
                        <RefreshCw className="h-3.5 w-3.5" /> Refresh
                    </Button>

                    {/* Filtered export: exports every record matching the filters below, with lead contact details */}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                size="sm"
                                disabled={loading || totalCount === 0 || exporting !== null}
                                className="h-9 gap-1.5 text-xs font-bold bg-cyan-600 text-white hover:bg-cyan-700 shadow-sm disabled:opacity-50"
                            >
                                {exporting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                                {exporting ? "Exporting..." : `Export (${totalCount.toLocaleString()})`}
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-60 bg-white p-1">
                            <div className="px-2 py-1.5 text-[10px] text-slate-500 leading-snug">
                                Exports the {totalCount.toLocaleString()} filtered call{totalCount === 1 ? "" : "s"} with each lead's contact details.
                            </div>
                            <DropdownMenuItem className="text-xs cursor-pointer gap-2" onClick={() => exportCalls("xlsx")}>
                                <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" /> Export as XLS (.xlsx)
                            </DropdownMenuItem>
                            <DropdownMenuItem className="text-xs cursor-pointer gap-2" onClick={() => exportCalls("csv")}>
                                <FileText className="h-3.5 w-3.5 text-slate-600" /> Export as CSV
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </div>

            {/* Quick Sub-navigation banner */}
            <div className="flex items-center gap-2 pb-1 overflow-x-auto">
                <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs font-semibold text-slate-600 hover:text-cyan-600 hover:bg-cyan-50"
                    onClick={() => router.push('/dashboard/campaigns/voice')}
                >
                    Overview
                </Button>
                <Button
                    variant="secondary"
                    size="sm"
                    className="h-8 text-xs font-bold bg-cyan-600 text-white hover:bg-cyan-700 shadow-sm"
                    onClick={() => router.push('/dashboard/campaigns/voice/logs')}
                >
                    Call Logs
                </Button>
                <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs font-semibold text-slate-600 hover:text-cyan-600 hover:bg-cyan-50"
                    onClick={() => router.push('/dashboard/campaigns/voice/analytics')}
                >
                    Analytics
                </Button>
            </div>

            {/* Search & Structured Filters */}
            <div className="rounded-xl border border-slate-200/90 bg-slate-50/60 p-3 space-y-3">
                <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5">
                    <div className="relative flex-1 min-w-[220px]">
                        <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                        <Input
                            type="text"
                            placeholder="Search lead by name, phone, notes, or summary..."
                            className="pl-9 h-9 text-xs bg-white border-slate-200"
                            value={searchInput}
                            onChange={e => {
                                setSearchInput(e.target.value);
                                setCurrentPage(1);
                            }}
                        />
                        {searchInput && (
                            <button
                                onClick={() => {
                                    setSearchInput("");
                                    setCurrentPage(1);
                                }}
                                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600"
                            >
                                <X className="h-4 w-4" />
                            </button>
                        )}
                    </div>

                    {/* Call Slot pills */}
                    <div className="flex flex-wrap items-center rounded-lg border border-slate-200 p-0.5 bg-white max-w-full shrink-0">
                        <button
                            onClick={() => { setCallSlotFilter("all"); setCurrentPage(1); }}
                            className={`px-2.5 py-1 text-xs font-semibold rounded ${callSlotFilter === "all" ? "bg-slate-100 text-slate-800" : "text-slate-500 hover:text-slate-800"}`}
                        >
                            All Touches
                        </button>
                        <button
                            onClick={() => { setCallSlotFilter("1"); setCurrentPage(1); }}
                            className={`px-2.5 py-1 text-xs font-semibold rounded ${callSlotFilter === "1" ? "bg-cyan-50 text-cyan-700 font-bold" : "text-slate-500 hover:text-cyan-700"}`}
                        >
                            Call 1
                        </button>
                        <button
                            onClick={() => { setCallSlotFilter("2"); setCurrentPage(1); }}
                            className={`px-2.5 py-1 text-xs font-semibold rounded ${callSlotFilter === "2" ? "bg-cyan-50 text-cyan-700 font-bold" : "text-slate-500 hover:text-cyan-700"}`}
                        >
                            Call 2
                        </button>
                        <button
                            onClick={() => { setCallSlotFilter("3"); setCurrentPage(1); }}
                            className={`px-2.5 py-1 text-xs font-semibold rounded ${callSlotFilter === "3" ? "bg-cyan-50 text-cyan-700 font-bold" : "text-slate-500 hover:text-cyan-700"}`}
                        >
                            Call 3
                        </button>
                    </div>
                </div>

                {/* Dropdown Filters Grid: Campaign, Call Type, Sentiment, Status, Sort, Reset */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 items-end">
                    {/* Campaign filter */}
                    <div className="space-y-1">
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                            Campaign
                        </label>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    className={`w-full h-9 justify-between text-xs font-medium bg-white ${
                                        selectedCampaigns.length > 0 ? 'border-cyan-300 bg-cyan-50/40 text-cyan-800' : 'border-slate-200 text-slate-700'
                                    }`}
                                >
                                    <span className="truncate flex items-center gap-1.5">
                                        <Filter className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                                        {selectedCampaigns.length === 0
                                            ? "All Campaigns"
                                            : selectedCampaigns.length === 1
                                                ? (campaignOptions.find(c => c.id === selectedCampaigns[0])?.alias ||
                                                    campaignOptions.find(c => c.id === selectedCampaigns[0])?.name ||
                                                    `Campaign ${selectedCampaigns[0]}`)
                                                : `${selectedCampaigns.length} Campaigns`}
                                    </span>
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="start" className="w-72 max-h-80 overflow-y-auto bg-white p-1">
                                <DropdownMenuItem
                                    className="text-xs font-bold cursor-pointer flex items-center justify-between"
                                    onClick={() => {
                                        setSelectedCampaigns([]);
                                        setCurrentPage(1);
                                    }}
                                >
                                    <span>All Campaigns</span>
                                    {selectedCampaigns.length === 0 && <span>✓</span>}
                                </DropdownMenuItem>
                                {campaignOptions.map(c => (
                                    <DropdownMenuItem
                                        key={c.id}
                                        className="text-xs cursor-pointer flex items-center justify-between gap-2"
                                        onClick={() => toggleCampaign(c.id)}
                                    >
                                        <div className="flex flex-col min-w-0">
                                            <span className="truncate font-medium">{c.alias || c.name}</span>
                                            {c.alias && <span className="text-[10px] text-slate-400 truncate">{c.name}</span>}
                                        </div>
                                        {selectedCampaigns.includes(c.id) && (
                                            <Badge className="h-4 px-1 text-[9px] bg-cyan-600 shrink-0">✓</Badge>
                                        )}
                                    </DropdownMenuItem>
                                ))}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>

                    {/* Call Type (Direction) dropdown */}
                    <div className="space-y-1">
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                            Call Type
                        </label>
                        <Select value={directionFilter} onValueChange={(v) => { setDirectionFilter(v); setCurrentPage(1); }}>
                            <SelectTrigger className="h-9 text-xs bg-white border-slate-200">
                                <SelectValue placeholder="All Types" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All Types</SelectItem>
                                <SelectItem value="outbound">Outbound</SelectItem>
                                <SelectItem value="inbound">Inbound</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    {/* Sentiment dropdown */}
                    <div className="space-y-1">
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                            Sentiment
                        </label>
                        <Select value={sentimentFilter} onValueChange={(v) => { setSentimentFilter(v); setCurrentPage(1); }}>
                            <SelectTrigger className="h-9 text-xs bg-white border-slate-200">
                                <SelectValue placeholder="All Sentiments" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All Sentiments</SelectItem>
                                <SelectItem value="positive">Positive</SelectItem>
                                <SelectItem value="neutral">Neutral</SelectItem>
                                <SelectItem value="negative">Negative</SelectItem>
                                <SelectItem value="dnd">DND (do not call)</SelectItem>
                                <SelectItem value="unknown">Unknown</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    {/* Status dropdown */}
                    <div className="space-y-1">
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                            Status
                        </label>
                        <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setCurrentPage(1); }}>
                            <SelectTrigger className="h-9 text-xs bg-white border-slate-200">
                                <SelectValue placeholder="All Statuses" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">All Statuses</SelectItem>
                                <SelectItem value="convertible" className="font-semibold text-cyan-700">
                                    Convertible (Callback / Interested / Pricing / Info)
                                </SelectItem>
                                <SelectGroup>
                                    <SelectLabel className="text-[10px] uppercase tracking-wider text-slate-400">Call outcome</SelectLabel>
                                    <SelectItem value="picked_up">Picked Up (Live)</SelectItem>
                                    <SelectItem value="voicemail">Voicemail</SelectItem>
                                    <SelectItem value="no_answer">No Answer (Ring Timeout)</SelectItem>
                                    <SelectItem value="busy">Busy</SelectItem>
                                    <SelectItem value="missed">Missed / Unanswered</SelectItem>
                                    <SelectItem value="not_picked_up">Not Picked Up (incl. Voicemail)</SelectItem>
                                </SelectGroup>
                                <SelectGroup>
                                    <SelectLabel className="text-[10px] uppercase tracking-wider text-slate-400">Lead outcome</SelectLabel>
                                    {LEAD_OUTCOME_OPTIONS.map(o => (
                                        <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>
                                    ))}
                                </SelectGroup>
                                {!KNOWN_STATUS_VALUES.includes(statusFilter) && (
                                    <SelectItem value={statusFilter} className="capitalize">
                                        Outcome: {statusFilter}
                                    </SelectItem>
                                )}
                            </SelectContent>
                        </Select>
                    </div>

                    {/* Sort dropdown */}
                    <div className="space-y-1">
                        <label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                            Sort
                        </label>
                        <Select value={sortBy} onValueChange={(v) => { setSortBy(v); setCurrentPage(1); }}>
                            <SelectTrigger className="h-9 text-xs bg-white border-slate-200">
                                <SelectValue placeholder="Newest First" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="newest">Newest First</SelectItem>
                                <SelectItem value="oldest">Oldest First</SelectItem>
                                <SelectItem value="longest">Longest Duration</SelectItem>
                                <SelectItem value="shortest">Shortest Duration</SelectItem>
                                <SelectItem value="highest_cost">Highest Cost</SelectItem>
                            </SelectContent>
                        </Select>
                    </div>

                    {/* Reset Filters button */}
                    <div>
                        <Button
                            variant="outline"
                            size="sm"
                            disabled={!hasActiveFilters}
                            onClick={resetFilters}
                            className="w-full h-9 text-xs font-semibold bg-white border-slate-200 text-slate-700 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 disabled:opacity-50 gap-1.5"
                        >
                            <X className="h-3.5 w-3.5" /> Reset Filters
                        </Button>
                    </div>
                </div>
            </div>

            {exportError && (
                <div role="alert" className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    <span>Export failed: {exportError}</span>
                    <button onClick={() => setExportError(null)} className="text-rose-500 hover:text-rose-700" aria-label="Dismiss">
                        <X className="h-3.5 w-3.5" />
                    </button>
                </div>
            )}

            {/* Calls Table */}
            <Card className="border-border shadow-sm bg-white overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-500 font-bold uppercase text-[10px] border-b border-border">
                            <tr>
                                <th className="px-4 py-3">Campaign</th>
                                <th className="px-4 py-3">Lead Name</th>
                                <th className="px-4 py-3">Phone</th>
                                <th className="px-4 py-3 text-center">Touch</th>
                                <th className="px-4 py-3 text-center">Direction</th>
                                <th className="px-4 py-3 text-center">Status</th>
                                <th className="px-4 py-3 text-center">Sentiment</th>
                                <th className="px-4 py-3 text-center">Duration</th>
                                <th className="px-4 py-3 text-center">Cost</th>
                                <th className="px-4 py-3">Call Date</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {calls.length === 0 ? (
                                <tr>
                                    <td colSpan={10} className="px-4 py-12 text-center text-slate-400">
                                        No voice campaign calls found.
                                    </td>
                                </tr>
                            ) : (
                                calls.map(call => (
                                    <tr
                                        key={call.id}
                                        onClick={() => openCallDetails(call)}
                                        className="hover:bg-slate-50/70 transition-colors cursor-pointer"
                                    >
                                        <td className="px-4 py-3">
                                            <CampaignLabel
                                                campaignId={call.campaignId}
                                                campaignName={call.campaignName}
                                                alias={call.campaignAlias}
                                                compact
                                            />
                                        </td>

                                        <td className="px-4 py-3">
                                            <div className="font-bold text-slate-900">{call.leadName}</div>
                                            {call.companyName && (
                                                <div className="text-[10px] text-slate-400 truncate max-w-[140px] flex items-center gap-1">
                                                    <Building className="h-2.5 w-2.5" />
                                                    <span>{call.companyName}</span>
                                                </div>
                                            )}
                                        </td>

                                        <td className="px-4 py-3 font-medium text-slate-700 font-mono text-[11px]">
                                            {call.phone}
                                        </td>

                                        <td className="px-4 py-3 text-center">
                                            <Badge variant="outline" className="text-[9px] font-bold bg-slate-50 text-slate-700 border-slate-200">
                                                Call {call.callNumber}
                                            </Badge>
                                        </td>

                                        <td className="px-4 py-3 text-center">
                                            <Badge
                                                variant="outline"
                                                className={`text-[9px] font-bold uppercase ${
                                                    call.isInbound
                                                        ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                                                        : 'bg-slate-50 text-slate-600 border-slate-200'
                                                }`}
                                            >
                                                {call.isInbound ? 'Inbound' : 'Outbound'}
                                            </Badge>
                                        </td>

                                        <td className="px-4 py-3 text-center">
                                            <Badge
                                                variant="outline"
                                                className={`text-[9px] font-bold uppercase ${
                                                    call.isPickedUp
                                                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                                        : call.status.toLowerCase().includes('voicemail')
                                                            ? 'bg-amber-50 text-amber-700 border-amber-200'
                                                            : 'bg-slate-50 text-slate-600 border-slate-200'
                                                }`}
                                            >
                                                {call.status}
                                            </Badge>
                                        </td>

                                        <td className="px-4 py-3 text-center">
                                            <Badge
                                                variant="outline"
                                                className={`text-[9px] font-bold uppercase ${
                                                    call.sentiment === 'positive'
                                                        ? 'bg-amber-50 text-amber-800 border-amber-300'
                                                        : call.sentiment === 'negative'
                                                        ? 'bg-rose-50 text-rose-700 border-rose-200'
                                                        : 'bg-slate-50 text-slate-600 border-slate-200'
                                                }`}
                                            >
                                                {call.sentiment}
                                                {call.sentimentScore !== null && (
                                                    <span className="ml-1 opacity-70">({call.sentimentScore.toFixed(2)})</span>
                                                )}
                                            </Badge>
                                        </td>

                                        <td className="px-4 py-3 text-center font-mono text-slate-700">
                                            {formatDuration(call.durationSeconds)}
                                        </td>

                                        <td className="px-4 py-3 text-center font-mono text-slate-700">
                                            {call.costUsd !== null && call.costUsd !== undefined ? `₹${call.costUsd.toLocaleString('en-IN', { maximumFractionDigits: 2, minimumFractionDigits: 2 })}` : 'N/A'}
                                        </td>

                                        <td className="px-4 py-3 text-slate-500 text-[11px] whitespace-nowrap">
                                            {call.callDate ? new Date(call.callDate).toLocaleString([], {
                                                month: 'short',
                                                day: 'numeric',
                                                year: 'numeric',
                                                hour: '2-digit',
                                                minute: '2-digit',
                                            }) : '—'}
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>

                {/* Pagination */}
                {totalPages > 1 && (
                    <div className="p-3 border-t border-border flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
                        <div>
                            Showing {(currentPage - 1) * CALLS_PER_PAGE + 1} to{" "}
                            {Math.min(currentPage * CALLS_PER_PAGE, totalCount)} of {totalCount} calls
                        </div>
                        <div className="flex items-center gap-1">
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-7 w-7 p-0"
                                disabled={currentPage <= 1}
                                onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))}
                            >
                                <ChevronLeft className="h-3.5 w-3.5" />
                            </Button>
                            <span className="px-2 font-semibold text-slate-700">
                                Page {currentPage} of {totalPages}
                            </span>
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-7 w-7 p-0"
                                disabled={currentPage >= totalPages}
                                onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))}
                            >
                                <ChevronRight className="h-3.5 w-3.5" />
                            </Button>
                        </div>
                    </div>
                )}
            </Card>

            {/* Modal for call details */}
            <CallDetailsModal
                open={modalOpen}
                onOpenChange={setModalOpen}
                call={selectedCall}
            />
        </div>
    );
}

export default function CampaignVoiceCallLogsPage() {
    return (
        <Suspense fallback={<SPLoader />}>
            <CampaignVoiceCallLogsInner />
        </Suspense>
    );
}

