"use client";

import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
    Users,
    MessageCircle,
    Send,
    Reply,
    Percent,
    Sparkles,
    Flame,
    RefreshCw,
    ChevronRight,
    AlertCircle,
    XCircle,
    Layers,
} from "lucide-react";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { useState, useEffect, useCallback, Suspense } from "react";
import { useRouter } from "next/navigation";
import { SPLoader } from "@/components/sp-loader";
import { CampaignLabel } from "@/components/dashboard/campaign-badge";
import {
    WaCampaignFilter,
    WaChatDialog,
    WaPageHeader,
    WaStatCard,
    WaStatusCell,
    useWaCampaignOptions,
} from "@/components/campaigns/wa-shared";
import { cn } from "@/lib/utils";
import type { CampaignWaOverviewStats, CampaignWaLead } from "@/lib/services/campaign-whatsapp";
import { useCampaignDateRange } from "@/context/CampaignDateContext";

type CampaignRow = CampaignWaOverviewStats["campaignBreakdown"][number];

function CampaignWhatsAppOverviewContent() {
    const router = useRouter();
    const { dateRange, setDateRange, fromIso, toIso } = useCampaignDateRange();

    const [stats, setStats] = useState<CampaignWaOverviewStats | null>(null);
    const [recentLeads, setRecentLeads] = useState<CampaignWaLead[]>([]);
    const campaignOptions = useWaCampaignOptions();
    const [selectedCampaigns, setSelectedCampaigns] = useState<string[]>([]);
    const [loading, setLoading] = useState(true);
    const [fetchError, setFetchError] = useState<string | null>(null);
    const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
    const [selectedLead, setSelectedLead] = useState<CampaignWaLead | null>(null);
    const [leadLoading, setLeadLoading] = useState(false);

    const fetchData = useCallback(async () => {
        setLoading(true);
        setFetchError(null);
        try {
            const params = new URLSearchParams();
            if (fromIso) params.set("from", fromIso);
            if (toIso) params.set("to", toIso);
            selectedCampaigns.forEach(c => params.append("campaignId", c));

            const res = await fetch(`/api/campaigns/whatsapp/overview?${params.toString()}`);
            if (!res.ok) {
                const errorJson = await res.json().catch(() => ({}));
                throw new Error(errorJson.error || errorJson.details || `Failed to fetch overview (HTTP ${res.status})`);
            }
            const json = await res.json();
            setStats(json.stats || null);

            const leadsParams = new URLSearchParams(params.toString());
            leadsParams.set("page", "1");
            leadsParams.set("pageSize", "6");
            const leadsRes = await fetch(`/api/campaigns/whatsapp/leads?${leadsParams.toString()}`);
            if (leadsRes.ok) {
                const leadsJson = await leadsRes.json();
                setRecentLeads(leadsJson.data || []);
            }
        } catch (err: any) {
            console.error("Failed to fetch WhatsApp overview:", err);
            setFetchError(err?.message || "Failed to fetch overview");
        } finally {
            setLoading(false);
        }
    }, [fromIso, toIso, selectedCampaigns]);

    useEffect(() => {
        fetchData();
    }, [fetchData]);

    useEffect(() => {
        if (!selectedLeadId) {
            setSelectedLead(null);
            return;
        }
        setLeadLoading(true);
        fetch(`/api/campaigns/whatsapp/leads/${selectedLeadId}`)
            .then(r => r.json())
            .then(json => setSelectedLead(json.lead || null))
            .catch(err => console.error("Failed to load lead detail:", err))
            .finally(() => setLeadLoading(false));
    }, [selectedLeadId]);

    const handleDateUpdate = (range: any) => {
        if (range?.range?.from) {
            setDateRange(range.range, range.label);
        } else {
            setDateRange(undefined);
        }
    };

    const toggleCampaign = (id: string) =>
        setSelectedCampaigns(prev => (prev.includes(id) ? prev.filter(c => c !== id) : [...prev, id]));

    useEffect(() => {
        if (loading) {
            const main = document.querySelector("main");
            if (main) main.scrollTop = 0;
        }
    }, [loading]);

    const totalSent = stats?.totalMessagesSent ?? 0;
    const maxStep = Math.max(1, ...(stats?.stepBreakdown || []).map(s => s.sentCount));

    return (
        <div className="space-y-8 pb-10 pt-6 px-1 sm:px-4 md:px-6 relative min-h-[500px]">
            {loading && <SPLoader />}

            <WaPageHeader
                title="WhatsApp Outreach Center"
                subtitle="Campaign WhatsApp outreach performance across all campaigns"
            >
                <WaCampaignFilter
                    options={campaignOptions}
                    selected={selectedCampaigns}
                    onToggle={toggleCampaign}
                    onClear={() => setSelectedCampaigns([])}
                />
                <DateRangePicker value={dateRange} onUpdate={handleDateUpdate} />
                <Button variant="outline" size="sm" className="h-10 gap-2 px-4" onClick={fetchData}>
                    <RefreshCw className="h-4 w-4" /> Refresh
                </Button>
            </WaPageHeader>

            {fetchError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-800 px-4 py-3 rounded-xl text-xs flex items-center justify-between shadow-sm">
                    <div className="flex items-center gap-2">
                        <AlertCircle className="h-4 w-4 text-rose-600 shrink-0" />
                        <span className="font-medium">{fetchError}</span>
                    </div>
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={fetchData}
                        className="h-7 text-xs border-rose-300 text-rose-700 hover:bg-rose-100 gap-1 font-semibold"
                    >
                        <RefreshCw className="h-3 w-3" /> Retry
                    </Button>
                </div>
            )}

            {/* All campaigns */}
            <div className="space-y-4">
                <SectionTitle
                    icon={<Layers className="h-5 w-5" />}
                    iconBg="bg-emerald-50 text-emerald-600"
                    title="All Campaigns"
                    subtitle={`${stats?.totalEnrolled ?? 0} leads with WhatsApp activity`}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-4">
                    <WaStatCard
                        title="Contacted Leads"
                        value={stats?.uniqueLeadsContacted ?? 0}
                        icon={Users}
                        tone="blue"
                        onClick={() => router.push("/dashboard/campaigns/whatsapp/leads")}
                    />
                    <WaStatCard
                        title="Messages Sent"
                        value={stats?.totalMessagesSent ?? 0}
                        icon={Send}
                        tone="emerald"
                        onClick={() => router.push("/dashboard/campaigns/whatsapp/chat")}
                    />
                    <WaStatCard
                        title="Total Replies"
                        value={stats?.totalReplies ?? 0}
                        sub={`${stats?.outboundReplies ?? 0} out · ${stats?.inboundReplies ?? 0} in`}
                        icon={Reply}
                        tone="emerald"
                        onClick={() => router.push("/dashboard/campaigns/whatsapp/chat")}
                    />
                    <WaStatCard title="Reply Rate" value={`${(stats?.replyRate ?? 0).toFixed(1)}%`} icon={Percent} tone="violet" />
                    <WaStatCard title="Failed" value={stats?.failedLeads ?? 0} icon={XCircle} tone="rose" />
                    <WaStatCard title="PF Leads" value={stats?.pfLeads ?? 0} sub="Product fit / qualified" icon={Flame} tone="purple" />
                    <WaStatCard title="Positive Leads" value={stats?.positiveLeads ?? 0} sub="Meetings & high intent" icon={Sparkles} tone="amber" />
                </div>

                <Card className="bg-white border-border shadow-sm">
                    <CardContent className="p-6">
                        <div className="flex items-center justify-between mb-5">
                            <div>
                                <h3 className="text-base font-bold text-slate-900">Sequence Breakdown</h3>
                                <p className="text-xs text-slate-500 mt-0.5">Bot message 1 – 6 stage distribution</p>
                            </div>
                            <MessageCircle className="h-4 w-4 text-slate-400" />
                        </div>
                        <div className="space-y-3">
                            {(stats?.stepBreakdown || []).map(item => {
                                const pct = totalSent > 0 ? (item.sentCount / totalSent) * 100 : 0;
                                const width = (item.sentCount / maxStep) * 100;
                                return (
                                    <div key={item.step} className="flex items-center gap-3">
                                        <span className="text-xs font-semibold text-slate-500 w-20">Msg {item.step}</span>
                                        <div className="flex-1 h-6 bg-slate-100 rounded-full overflow-hidden relative">
                                            <div
                                                className={cn(
                                                    "h-full rounded-full transition-all duration-500",
                                                    item.step <= 2 ? "bg-blue-500" : item.step <= 4 ? "bg-violet-500" : "bg-indigo-500"
                                                )}
                                                style={{ width: `${width}%` }}
                                            />
                                            {item.sentCount > 0 && (
                                                <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold text-slate-700">
                                                    {item.sentCount} ({pct.toFixed(0)}%)
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* One section per campaign (only when more than one is in scope) */}
            {(stats?.campaignBreakdown?.length ?? 0) > 1 &&
                stats!.campaignBreakdown.map(c => <CampaignSection key={c.campaignId} c={c} />)}

            {!loading && !fetchError && (stats?.campaignBreakdown?.length ?? 0) === 0 && (
                <Card className="border-border bg-white shadow-sm">
                    <CardContent className="p-8 text-center text-sm text-slate-400">
                        No campaign WhatsApp data for the selected range.
                    </CardContent>
                </Card>
            )}

            {/* Recent activity */}
            <Card className="border-border shadow-sm bg-white">
                <div className="p-4 border-b border-border flex items-center justify-between">
                    <div>
                        <h2 className="text-sm font-bold text-slate-900">Recent WhatsApp Activity</h2>
                        <p className="text-xs text-slate-400">Latest contacted leads and customer replies</p>
                    </div>
                    <Button
                        variant="ghost"
                        size="sm"
                        className="text-xs text-emerald-600 hover:text-emerald-700 h-7"
                        onClick={() => router.push("/dashboard/campaigns/whatsapp/leads")}
                    >
                        View All Leads <ChevronRight className="h-3.5 w-3.5 ml-1" />
                    </Button>
                </div>
                <CardContent className="p-0">
                    <div className="divide-y divide-border">
                        {recentLeads.length === 0 ? (
                            <div className="p-8 text-center text-slate-400 text-xs">No recent WhatsApp activity found.</div>
                        ) : (
                            recentLeads.map(lead => (
                                <div
                                    key={lead.id}
                                    onClick={() => setSelectedLeadId(lead.id)}
                                    className="p-4 hover:bg-slate-50/70 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer"
                                >
                                    <div className="flex items-start gap-3">
                                        <div className="h-9 w-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center shrink-0">
                                            <MessageCircle className="h-4 w-4" />
                                        </div>
                                        <div>
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className="font-bold text-sm text-slate-900">{lead.fullName}</span>
                                                <CampaignLabel
                                                    campaignId={lead.campaignId}
                                                    campaignName={lead.campaignName}
                                                    alias={lead.campaignAlias}
                                                    compact
                                                />
                                                {lead.isPositive && (
                                                    <Badge className="bg-emerald-100 text-emerald-800 border-none text-[9px] font-bold uppercase">
                                                        Positive
                                                    </Badge>
                                                )}
                                                {lead.isPf && (
                                                    <Badge className="bg-purple-100 text-purple-800 border-none text-[9px] font-bold uppercase">
                                                        PF
                                                    </Badge>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-3 text-xs text-slate-500 mt-1 flex-wrap">
                                                <span>{lead.mobileNumber || "No phone"}</span>
                                                {lead.companyName && <span>• {lead.companyName}</span>}
                                                <span>• {lead.messagesSentCount} sent</span>
                                                <span>• {lead.repliesCount} replies</span>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-3 self-end sm:self-center">
                                        <WaStatusCell lead={lead} />
                                        <Button variant="ghost" size="sm" className="h-8 text-xs font-bold text-emerald-600">
                                            View Chat <ChevronRight className="h-3 w-3 ml-0.5" />
                                        </Button>
                                    </div>
                                </div>
                            ))
                        )}
                    </div>
                </CardContent>
            </Card>

            <WaChatDialog
                open={!!selectedLeadId}
                onOpenChange={open => !open && setSelectedLeadId(null)}
                lead={selectedLead}
                loading={leadLoading}
            />
        </div>
    );
}

function SectionTitle({
    icon,
    iconBg,
    title,
    subtitle,
}: {
    icon: React.ReactNode;
    iconBg: string;
    title: React.ReactNode;
    subtitle: string;
}) {
    return (
        <div className="flex items-center gap-3">
            <div className={cn("p-2 rounded-lg", iconBg)}>{icon}</div>
            <div>
                <h2 className="text-lg font-bold text-slate-900">{title}</h2>
                <p className="text-xs text-slate-500">{subtitle}</p>
            </div>
        </div>
    );
}

function CampaignSection({ c }: { c: CampaignRow }) {
    const outbound = c.totalReplies - c.inboundReplies;
    const replyRate = c.leadsContacted > 0 ? (outbound / c.leadsContacted) * 100 : 0;
    return (
        <div className="space-y-4">
            <SectionTitle
                icon={<MessageCircle className="h-5 w-5" />}
                iconBg="bg-blue-50 text-blue-600"
                title={
                    <CampaignLabel
                        campaignId={c.campaignId === "unknown" ? null : Number(c.campaignId)}
                        campaignName={c.campaignName}
                        alias={c.campaignAlias}
                        showUnassigned
                    />
                }
                subtitle={c.campaignName}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7 gap-4">
                <WaStatCard title="Contacted Leads" value={c.leadsContacted} icon={Users} tone="blue" />
                <WaStatCard title="Messages Sent" value={c.messagesSent} icon={Send} tone="emerald" />
                <WaStatCard
                    title="Total Replies"
                    value={c.totalReplies}
                    sub={`${outbound} out · ${c.inboundReplies} in`}
                    icon={Reply}
                    tone="emerald"
                />
                <WaStatCard title="Reply Rate" value={`${replyRate.toFixed(1)}%`} icon={Percent} tone="violet" />
                <WaStatCard title="Failed" value={c.failedLeads} icon={XCircle} tone="rose" />
                <WaStatCard title="PF Leads" value={c.pfLeads} icon={Flame} tone="purple" />
                <WaStatCard title="Positive Leads" value={c.positiveLeads} icon={Sparkles} tone="amber" />
            </div>
        </div>
    );
}

export default function CampaignWhatsAppOverviewPage() {
    return (
        <Suspense fallback={<SPLoader />}>
            <CampaignWhatsAppOverviewContent />
        </Suspense>
    );
}
