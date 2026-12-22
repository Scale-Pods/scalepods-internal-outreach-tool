"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { TrendingUp, Users, MessageSquare, Send, RefreshCw, X, Sparkles, Flame } from "lucide-react";
import {
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
    AreaChart,
    Area,
    BarChart,
    Bar,
    Cell,
} from "recharts";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { SPLoader } from "@/components/sp-loader";
import {
    WaAnalyticCard,
    WaCampaignFilter,
    WaPageHeader,
    useWaCampaignOptions,
} from "@/components/campaigns/wa-shared";
import type { CampaignWaOverviewStats } from "@/lib/services/campaign-whatsapp";
import { useCampaignDateRange } from "@/context/CampaignDateContext";

const BAR_COLORS = ["#6366f1", "#f97316", "#a855f7", "#10b981", "#06b6d4", "#f43f5e", "#eab308"];

const TOOLTIP_STYLE = {
    borderRadius: "12px",
    border: "1px solid #e2e8f0",
    boxShadow: "0 10px 15px -3px rgba(0,0,0,0.1)",
    fontSize: "12px",
    padding: "8px 12px",
};

export default function CampaignWhatsAppAnalyticsPage() {
    const { dateRange, setDateRange, fromIso, toIso } = useCampaignDateRange();

    const [stats, setStats] = useState<CampaignWaOverviewStats | null>(null);
    const [trendData, setTrendData] = useState<{ date: string; sent: number; replies: number }[]>([]);
    const [loading, setLoading] = useState(true);

    const campaignOptions = useWaCampaignOptions();
    const [selectedCampaigns, setSelectedCampaigns] = useState<string[]>([]);

    const fetchAnalytics = useCallback(async () => {
        setLoading(true);
        try {
            const params = new URLSearchParams();
            if (fromIso) params.set("from", fromIso);
            if (toIso) params.set("to", toIso);
            selectedCampaigns.forEach(c => params.append("campaignId", c));

            const res = await fetch(`/api/campaigns/whatsapp/analytics?${params.toString()}`);
            if (!res.ok) throw new Error("Failed to fetch analytics");
            const json = await res.json();
            setStats(json.overview || null);
            setTrendData(json.trendData || []);
        } catch (err) {
            console.error("Failed to fetch WhatsApp analytics:", err);
        } finally {
            setLoading(false);
        }
    }, [fromIso, toIso, selectedCampaigns]);

    useEffect(() => {
        fetchAnalytics();
    }, [fetchAnalytics]);

    const handleDateUpdate = (range: any) => {
        if (range?.range?.from) {
            setDateRange(range.range, range.label);
        } else {
            setDateRange(undefined);
        }
    };

    const toggleCampaign = (id: string) =>
        setSelectedCampaigns(prev => (prev.includes(id) ? prev.filter(c => c !== id) : [...prev, id]));

    const hasActiveFilters = selectedCampaigns.length > 0;

    const positiveRate = useMemo(() => {
        if (!stats?.uniqueLeadsContacted) return 0;
        return Math.round((stats.positiveLeads / stats.uniqueLeadsContacted) * 1000) / 10;
    }, [stats]);

    const campaignName = (c: CampaignWaOverviewStats["campaignBreakdown"][number]) =>
        c.campaignAlias || c.campaignName;

    const repliesByCampaign = useMemo(
        () => (stats?.campaignBreakdown || []).map(c => ({ name: campaignName(c), value: c.totalReplies })),
        [stats]
    );

    const campaignChartData = useMemo(
        () =>
            (stats?.campaignBreakdown || []).map(c => ({
                name: campaignName(c),
                sent: c.messagesSent,
                replies: c.totalReplies,
                positive: c.positiveLeads,
            })),
        [stats]
    );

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
                title="Campaign WhatsApp Analytics"
                subtitle="Engagement performance, reply rates and funnel metrics across campaigns"
            >
                <WaCampaignFilter
                    options={campaignOptions}
                    selected={selectedCampaigns}
                    onToggle={toggleCampaign}
                    onClear={() => setSelectedCampaigns([])}
                />
                <DateRangePicker value={dateRange} onUpdate={handleDateUpdate} />
                {hasActiveFilters && (
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                            setSelectedCampaigns([]);
                            setDateRange(undefined);
                        }}
                        className="h-10 gap-2 text-xs font-semibold text-rose-600 hover:text-rose-700 hover:bg-rose-50 px-3 border border-rose-100"
                    >
                        <X className="h-3.5 w-3.5" /> Reset
                    </Button>
                )}
                <Button variant="outline" size="sm" onClick={fetchAnalytics} className="h-10 w-10 p-0 border-slate-200">
                    <RefreshCw className="h-4 w-4 text-slate-600" />
                </Button>
            </WaPageHeader>

            {/* KPI cards */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                <WaAnalyticCard
                    title="Outbound Pulses"
                    value={(stats?.totalMessagesSent ?? 0).toLocaleString()}
                    label="Total Messages"
                    icon={Send}
                    tone="blue"
                />
                <WaAnalyticCard
                    title="Direct Responses"
                    value={(stats?.totalReplies ?? 0).toLocaleString()}
                    label={`${stats?.outboundReplies ?? 0} outbound · ${stats?.inboundReplies ?? 0} inbound`}
                    icon={MessageSquare}
                    tone="emerald"
                />
                <WaAnalyticCard
                    title="Efficiency Score"
                    value={`${(stats?.replyRate ?? 0).toFixed(1)}%`}
                    label="Response Rate"
                    icon={TrendingUp}
                    tone="violet"
                />
                <WaAnalyticCard
                    title="Audience Reach"
                    value={(stats?.uniqueLeadsContacted ?? 0).toLocaleString()}
                    label={`Unique Leads · ${stats?.totalEnrolled ?? 0} enrolled`}
                    icon={Users}
                    tone="blue"
                />
                <WaAnalyticCard
                    title="Positive Leads"
                    value={(stats?.positiveLeads ?? 0).toLocaleString()}
                    label={`${positiveRate}% positive rate`}
                    icon={Sparkles}
                    tone="amber"
                />
                <WaAnalyticCard
                    title="PF Leads"
                    value={(stats?.pfLeads ?? 0).toLocaleString()}
                    label={`Product fit qualified · ${stats?.failedLeads ?? 0} failed`}
                    icon={Flame}
                    tone="purple"
                />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Engagement trend */}
                <Card className="lg:col-span-2 border-slate-200/60 shadow-sm bg-white overflow-hidden min-w-0">
                    <CardHeader className="px-6 py-4 border-b border-slate-50">
                        <CardTitle className="text-sm font-bold text-slate-800">Engagement Trends</CardTitle>
                        <CardDescription className="text-[11px]">Messages sent vs. replies received</CardDescription>
                    </CardHeader>
                    <CardContent className="p-6">
                        {trendData.length === 0 ? (
                            <div className="h-[250px] flex items-center justify-center text-slate-400 text-xs">
                                No daily message activity in the selected date range.
                            </div>
                        ) : (
                            <div className="h-[250px] w-full">
                                <ResponsiveContainer width="100%" height="100%">
                                    <AreaChart data={trendData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                        <defs>
                                            <linearGradient id="waColorSent" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="5%" stopColor="#3b82f6" stopOpacity={0.15} />
                                                <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                                            </linearGradient>
                                            <linearGradient id="waColorReplied" x1="0" y1="0" x2="0" y2="1">
                                                <stop offset="5%" stopColor="#10b981" stopOpacity={0.15} />
                                                <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                                            </linearGradient>
                                        </defs>
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                        <XAxis dataKey="date" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: "#64748b" }} dy={10} />
                                        <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: "#64748b" }} width={35} />
                                        <Tooltip contentStyle={TOOLTIP_STYLE} itemStyle={{ padding: "2px 0" }} />
                                        <Area type="monotone" dataKey="sent" name="Sent" stroke="#3b82f6" strokeWidth={2.5} fill="url(#waColorSent)" animationDuration={1000} />
                                        <Area type="monotone" dataKey="replies" name="Replied" stroke="#10b981" strokeWidth={2.5} fill="url(#waColorReplied)" animationDuration={1000} />
                                    </AreaChart>
                                </ResponsiveContainer>
                            </div>
                        )}
                    </CardContent>
                </Card>

                {/* Replies by campaign */}
                <Card className="border-slate-200/60 shadow-sm bg-white overflow-hidden min-w-0">
                    <CardHeader className="px-6 py-4 border-b border-slate-50">
                        <CardTitle className="text-sm font-bold text-slate-800">Channel Distribution</CardTitle>
                        <CardDescription className="text-[11px]">Replies by campaign</CardDescription>
                    </CardHeader>
                    <CardContent className="p-6">
                        {repliesByCampaign.length === 0 ? (
                            <div className="h-[250px] flex items-center justify-center text-slate-400 text-xs">
                                No campaign replies in range.
                            </div>
                        ) : (
                            <div className="h-[250px] w-full">
                                <ResponsiveContainer width="100%" height="100%">
                                    <BarChart data={repliesByCampaign} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                        <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: "#64748b" }} dy={10} />
                                        <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: "#64748b" }} width={35} allowDecimals={false} />
                                        <Tooltip cursor={{ fill: "#f8fafc" }} contentStyle={TOOLTIP_STYLE} />
                                        <Bar dataKey="value" name="Replies" radius={[6, 6, 0, 0]} barSize={40}>
                                            {repliesByCampaign.map((_, i) => (
                                                <Cell key={i} fill={BAR_COLORS[i % BAR_COLORS.length]} />
                                            ))}
                                        </Bar>
                                    </BarChart>
                                </ResponsiveContainer>
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>

            {/* Campaign comparison */}
            <Card className="border-slate-200/60 shadow-sm bg-white overflow-hidden min-w-0">
                <CardHeader className="px-6 py-4 border-b border-slate-50">
                    <CardTitle className="text-sm font-bold text-slate-800">Campaign Comparison</CardTitle>
                    <CardDescription className="text-[11px]">Outreach messages, replies and positive leads by campaign</CardDescription>
                </CardHeader>
                <CardContent className="p-6">
                    {campaignChartData.length === 0 ? (
                        <div className="h-60 flex items-center justify-center text-slate-400 text-xs">
                            No campaigns with WhatsApp activity in selected range.
                        </div>
                    ) : (
                        <div className="h-60 w-full">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={campaignChartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: "#64748b" }} dy={10} />
                                    <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: "#64748b" }} width={35} />
                                    <Tooltip cursor={{ fill: "#f8fafc" }} contentStyle={TOOLTIP_STYLE} />
                                    <Bar dataKey="sent" name="Messages Sent" fill="#3b82f6" radius={[4, 4, 0, 0]} />
                                    <Bar dataKey="replies" name="Replies" fill="#10b981" radius={[4, 4, 0, 0]} />
                                    <Bar dataKey="positive" name="Positive Leads" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    )}
                </CardContent>
            </Card>
        </div>
    );
}
