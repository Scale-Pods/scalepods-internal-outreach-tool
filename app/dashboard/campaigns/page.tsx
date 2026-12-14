import { Suspense } from "react";
import Link from "next/link";
import {
    Users, Send, Reply, MessageCircle, Sparkles, Phone,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { CampaignLabel, InstantlyStatusBadge, campaignColorClasses } from "@/components/dashboard/campaign-badge";
import { CampaignDateFilter } from "@/components/campaigns/campaign-date-filter";
import { resolveCampaignRange } from "@/lib/campaign-date-range";
import {
    getCampaignsDashboardStats,
    getCampaignsSummary,
    type CampaignSummary,
} from "@/lib/services/campaigns";

export const dynamic = "force-dynamic";

type SearchParams = Promise<{ [key: string]: string | string[] | undefined }>;

function first(v: string | string[] | undefined): string | undefined {
    return Array.isArray(v) ? v[0] : v;
}

export default async function CampaignsDashboardPage({ searchParams }: { searchParams: SearchParams }) {
    const sp = await searchParams;
    // Server decides the range: URL params, otherwise the last 7 days.
    const range = resolveCampaignRange(first(sp.from), first(sp.to));

    return (
        <div className="space-y-6 sm:space-y-8 pb-8 sm:pb-10 pt-4 sm:pt-6 relative px-1 sm:px-2 md:px-4 min-h-[500px]">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-5 sm:pb-6 mb-2">
                <div>
                    <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">Campaigns</h1>
                    <p className="text-xs sm:text-sm text-slate-500 mt-1">
                        Multi-channel outreach performance across all campaigns
                    </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full md:w-auto">
                    <CampaignDateFilter from={range.from} to={range.to} />
                </div>
            </div>

            {/* Header renders immediately; the data streams in. Keyed on the
                range so changing the filter re-shows the skeleton. */}
            <Suspense key={`${range.from}|${range.to}`} fallback={<DashboardSkeleton />}>
                <DashboardData from={range.from} to={range.to} />
            </Suspense>
        </div>
    );
}

async function DashboardData({ from, to }: { from: string; to: string }) {
    const [stats, campaigns] = await Promise.all([
        getCampaignsDashboardStats({ from, to }),
        getCampaignsSummary({ from, to }),
    ]);

    // Carry the active range into drill-down links so sub-pages open on the same window.
    const rangeQs = `from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
    const withRange = (path: string) => `${path}${path.includes("?") ? "&" : "?"}${rangeQs}`;

    return (
        <>
            {/* Core Campaign Metrics — channel-specific breakdowns live on the
                Email / WhatsApp / Voice dashboards themselves. */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <MetricCard
                    title="Total Leads"
                    value={stats.totalLeads.toLocaleString()}
                    icon={<Users className="h-5 w-5" />}
                    iconBg="bg-indigo-50 text-indigo-600"
                    href={withRange("/dashboard/campaigns/leads")}
                />
                <MetricCard
                    title="Active Campaigns"
                    value={stats.totalCampaigns.toLocaleString()}
                    icon={<Sparkles className="h-5 w-5" />}
                    iconBg="bg-violet-50 text-violet-600"
                />
                <MetricCard
                    title="Emails Sent"
                    value={stats.emailSent.toLocaleString()}
                    icon={<Send className="h-5 w-5" />}
                    iconBg="bg-blue-50 text-blue-600"
                    href={withRange("/dashboard/campaigns/email")}
                />
                <MetricCard
                    title="Email Replied"
                    value={stats.emailReplied.toLocaleString()}
                    icon={<Reply className="h-5 w-5" />}
                    iconBg="bg-cyan-50 text-cyan-600"
                    href={withRange("/dashboard/campaigns/email")}
                />
                <MetricCard
                    title="WhatsApp Sent"
                    value={(stats.whatsappSent ?? 0).toLocaleString()}
                    icon={<MessageCircle className="h-5 w-5" />}
                    iconBg="bg-emerald-50 text-emerald-600"
                    href={withRange("/dashboard/campaigns/whatsapp")}
                />
                <MetricCard
                    title="WhatsApp Replied"
                    value={(stats.whatsappReplies ?? 0).toLocaleString()}
                    icon={<Reply className="h-5 w-5" />}
                    iconBg="bg-teal-50 text-teal-600"
                    href={withRange("/dashboard/campaigns/whatsapp/chat")}
                />
                <MetricCard
                    title="Total Voice Calls"
                    value={(stats.voiceCalls ?? 0).toLocaleString()}
                    icon={<Phone className="h-5 w-5" />}
                    iconBg="bg-violet-50 text-violet-600"
                    href={withRange("/dashboard/campaigns/voice")}
                />
            </div>

            <div>
                <div className="flex items-center justify-between mb-4">
                    <div>
                        <h2 className="text-lg font-bold text-slate-900">Campaigns</h2>
                        <p className="text-xs text-slate-500 mt-0.5">Performance breakdown by campaign</p>
                    </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                    {campaigns.map((c) => (
                        <CampaignCard
                            key={c.campaignId}
                            campaign={c}
                            href={withRange(String(c.campaignId) === "unknown"
                                ? "/dashboard/campaigns/leads"
                                : `/dashboard/campaigns/leads?campaignId=${encodeURIComponent(String(c.campaignId))}`)}
                        />
                    ))}
                    {campaigns.length === 0 && (
                        <p className="text-sm text-slate-400 py-10 text-center col-span-full">No campaigns found.</p>
                    )}
                </div>
            </div>
        </>
    );
}

function DashboardSkeleton() {
    return (
        <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {Array.from({ length: 7 }).map((_, i) => (
                    <div key={i} className="h-[78px] rounded-xl bg-slate-100 animate-pulse" />
                ))}
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                {Array.from({ length: 3 }).map((_, i) => (
                    <div key={i} className="h-[190px] rounded-xl bg-slate-100 animate-pulse" />
                ))}
            </div>
        </>
    );
}

function MetricCard({ title, value, icon, iconBg, href }: {
    title: string; value: number | string;
    icon: React.ReactNode; iconBg: string; href?: string;
}) {
    const card = (
        <Card className={cn("border-border bg-white shadow-sm transition-all", href && "cursor-pointer hover:shadow-md")}>
            <CardContent className="p-4 flex items-center justify-between">
                <div className="flex-1 min-w-0">
                    <h3 className="text-xl font-bold text-slate-900">{value}</h3>
                    <p className="text-xs font-semibold text-slate-600 mt-0.5">{title}</p>
                </div>
                <div className={cn("p-2.5 rounded-xl shrink-0", iconBg)}>
                    {icon}
                </div>
            </CardContent>
        </Card>
    );
    return href ? <Link href={href} className="block">{card}</Link> : card;
}

function CampaignCard({ campaign, href }: { campaign: CampaignSummary; href: string }) {
    const isUnassigned = String(campaign.campaignId) === "unknown";
    const displayName = isUnassigned ? "Unassigned leads" : `ScalePods Internal Outreach ${campaign.campaignId}`;
    const primaryHeading = (campaign.campaignAlias && campaign.campaignAlias.trim()) || displayName;

    const whatsappSent = campaign.whatsappSent ?? 0;
    const whatsappReplies = campaign.whatsappReplies ?? 0;
    const whatsappFailed = campaign.whatsappFailed ?? 0;
    const voiceCalls = campaign.voiceCalls ?? 0;
    const sent = campaign.emailSent + whatsappSent;
    const replied = campaign.replied ?? campaign.emailReplied;

    return (
        <Link href={href} className="block">
            <Card className={cn("h-full border shadow-sm cursor-pointer hover:shadow-md transition-all overflow-hidden", campaignColorClasses(campaign.color))}>
                <CardContent className="h-full p-5 bg-white">
                    <div className="flex items-start justify-between gap-2 mb-4">
                        <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2 mb-1.5">
                                <CampaignLabel
                                    campaignId={campaign.campaignId}
                                    campaignName={displayName}
                                    alias={campaign.campaignAlias}
                                    showUnassigned={!isUnassigned}
                                    badgeClassName="mb-0.5"
                                />
                                <span
                                    className="shrink-0"
                                    title={campaign.statusSource === "whatsapp" ? "WhatsApp campaign status" : "Email campaign status"}
                                >
                                    <InstantlyStatusBadge status={campaign.status} />
                                </span>
                            </div>
                            <p className="text-xl font-bold text-slate-900 truncate">{primaryHeading}</p>
                        </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2 mb-4">
                        <CardStat label="Leads" value={campaign.totalLeads} />
                        <CardStat label="Sent" value={sent} />
                        <CardStat label="Replied" value={replied} />
                    </div>

                    <dl className="space-y-1 mb-4 text-[11px] text-slate-600">
                        {(campaign.emailSent > 0 || campaign.emailReplied > 0) && (
                            <ChannelLine label="Email" value={`${campaign.emailSent.toLocaleString()} sent · ${campaign.emailReplied.toLocaleString()} replied`} />
                        )}
                        {campaign.emailAllTime && (
                            <ChannelLine label="Email, all time" value={`${campaign.emailAllTime.sent.toLocaleString()} sent · ${campaign.emailAllTime.replies.toLocaleString()} replies`} />
                        )}
                        {(whatsappSent > 0 || whatsappReplies > 0) && (
                            <ChannelLine label="WhatsApp" value={`${whatsappSent.toLocaleString()} sent · ${whatsappReplies.toLocaleString()} replies`} />
                        )}
                        {voiceCalls > 0 && (
                            <ChannelLine label="Voice" value={`${voiceCalls.toLocaleString()} calls · ${(campaign.voiceAnswered ?? 0).toLocaleString()} answered`} />
                        )}
                    </dl>

                    <div className="flex items-center gap-2 flex-wrap text-[10px] font-bold">
                        <span className="px-2 py-1 rounded-full bg-emerald-50 text-emerald-700">{campaign.contacted} Contacted</span>
                        <span className="px-2 py-1 rounded-full bg-slate-100 text-slate-600">{campaign.newLeads} New</span>
                        {whatsappFailed > 0 && <span className="px-2 py-1 rounded-full bg-rose-50 text-rose-700">{whatsappFailed} WhatsApp Failed</span>}
                        {campaign.unsubscribed > 0 && <span className="px-2 py-1 rounded-full bg-rose-50 text-rose-700">{campaign.unsubscribed} Unsub</span>}
                        {campaign.bounced > 0 && <span className="px-2 py-1 rounded-full bg-amber-50 text-amber-700">{campaign.bounced} Bounced</span>}
                    </div>
                </CardContent>
            </Card>
        </Link>
    );
}

function CardStat({ label, value }: { label: string; value: number }) {
    return (
        <div className="text-center">
            <p className="text-lg font-bold text-slate-900">{value.toLocaleString()}</p>
            <p className="text-[10px] font-bold text-slate-500 uppercase">{label}</p>
        </div>
    );
}

function ChannelLine({ label, value }: { label: string; value: string }) {
    return (
        <div className="flex justify-between gap-2">
            <dt className="font-semibold text-slate-500">{label}</dt>
            <dd className="text-right">{value}</dd>
        </div>
    );
}
