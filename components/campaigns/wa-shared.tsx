"use client";

/**
 * Shared building blocks for the Campaigns → WhatsApp module (Overview, Chat,
 * Leads, Analytics). The look mirrors the WhatsApp CRM module so both feel the
 * same; the data comes from the campaign leads (outreach_leads).
 */

import { useEffect, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import * as VisuallyHidden from "@radix-ui/react-visually-hidden";
import { ChevronLeft, ChevronRight, Filter, MoreHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";
import { CampaignWhatsAppChatDetail } from "@/components/dashboard/campaign-whatsapp-chat-detail";
import type { CampaignWaLead } from "@/lib/services/campaign-whatsapp";
import {
    getWhatsAppFailureBadgeClasses,
    getWhatsAppFailureCategory,
    getWhatsAppFailureLabel,
    getWhatsAppFailureShortLabel,
} from "@/lib/whatsapp-failure";

export interface WaCampaignOption {
    id: string;
    name: string;
    alias?: string | null;
}

/** Loads the campaign list used by every campaign filter dropdown. */
export function useWaCampaignOptions(): WaCampaignOption[] {
    const [options, setOptions] = useState<WaCampaignOption[]>([]);
    useEffect(() => {
        let cancelled = false;
        fetch("/api/campaigns/channel-stats?channel=whatsapp")
            .then(r => (r.ok ? r.json() : null))
            .then(json => {
                if (cancelled || !json) return;
                setOptions(
                    (json.campaignOptions || []).map((c: any) => ({
                        id: String(c.id || c.campaign_id),
                        name: c.name || c.campaign_name || `Campaign ${c.id || c.campaign_id}`,
                        alias: c.alias || null,
                    }))
                );
            })
            .catch(err => console.error("Failed to fetch campaign options:", err));
        return () => {
            cancelled = true;
        };
    }, []);
    return options;
}

/** "All Campaigns" multi-select dropdown. */
export function WaCampaignFilter({
    options,
    selected,
    onToggle,
    onClear,
}: {
    options: WaCampaignOption[];
    selected: string[];
    onToggle: (id: string) => void;
    onClear: () => void;
}) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-10 gap-1.5 text-xs font-semibold px-4">
                    <Filter className="h-3.5 w-3.5 text-slate-500" />
                    {selected.length === 0
                        ? "All Campaigns"
                        : `${selected.length} Campaign${selected.length > 1 ? "s" : ""}`}
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60 bg-white p-1 border border-border shadow-md">
                <DropdownMenuItem className="text-xs font-bold cursor-pointer" onClick={onClear}>
                    All Campaigns
                </DropdownMenuItem>
                {options.length === 0 ? (
                    <div className="px-2 py-1.5 text-xs text-slate-400 italic">No campaigns found</div>
                ) : (
                    options.map(c => (
                        <DropdownMenuItem
                            key={c.id}
                            className="text-xs cursor-pointer flex items-center justify-between gap-2"
                            onSelect={e => {
                                e.preventDefault();
                                onToggle(c.id);
                            }}
                        >
                            <div className="flex flex-col min-w-0">
                                <span className="truncate font-medium">{c.alias || c.name}</span>
                                {c.alias && <span className="text-[10px] text-slate-400 truncate">{c.name}</span>}
                            </div>
                            {selected.includes(c.id) && (
                                <Badge className="h-4 px-1 text-[9px] bg-emerald-600 text-white shrink-0">Active</Badge>
                            )}
                        </DropdownMenuItem>
                    ))
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/** Page header: title + subtitle on the left, controls on the right. */
export function WaPageHeader({
    title,
    subtitle,
    children,
}: {
    title: string;
    subtitle: string;
    children?: React.ReactNode;
}) {
    return (
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-slate-100 pb-6 mb-2">
            <div>
                <h1 className="text-2xl font-bold text-slate-900 tracking-tight">{title}</h1>
                <p className="text-slate-500 text-sm mt-1">{subtitle}</p>
            </div>
            <div className="flex flex-wrap items-center gap-3">{children}</div>
        </div>
    );
}

/** Metric card with the icon above the number (Chat page). */
export function WaMetricCard({
    title,
    value,
    desc,
    icon: Icon,
    tone = "emerald",
}: {
    title: string;
    value: number | string;
    desc?: string;
    icon: any;
    tone?: "emerald" | "blue" | "violet" | "rose" | "amber" | "purple";
}) {
    return (
        <Card className="bg-white border-border shadow-sm">
            <CardContent className="p-4">
                <div className={cn("p-2 rounded-lg w-fit mb-2", TONE[tone])}>
                    <Icon className="h-5 w-5" />
                </div>
                <h3 className="text-2xl font-bold text-slate-900">{value}</h3>
                <p className="text-xs font-medium text-slate-500">{title}</p>
                {desc && <p className="text-[10px] text-slate-400 mt-1">{desc}</p>}
            </CardContent>
        </Card>
    );
}

/** Metric card with the number on the left and the icon on the right (Overview). */
export function WaStatCard({
    title,
    value,
    icon: Icon,
    tone = "emerald",
    sub,
    onClick,
}: {
    title: string;
    value: number | string;
    icon: any;
    tone?: "emerald" | "blue" | "violet" | "rose" | "amber" | "purple";
    sub?: string;
    onClick?: () => void;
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
                    {sub && <p className="text-[10px] text-slate-400 mt-0.5 truncate">{sub}</p>}
                </div>
                <div className={cn("p-2.5 rounded-xl shrink-0", TONE[tone])}>
                    <Icon className="h-5 w-5" />
                </div>
            </CardContent>
        </Card>
    );
}

const TONE: Record<string, string> = {
    emerald: "bg-emerald-50 text-emerald-600",
    blue: "bg-blue-50 text-blue-600",
    violet: "bg-violet-50 text-violet-600",
    rose: "bg-rose-50 text-rose-600",
    amber: "bg-amber-50 text-amber-600",
    purple: "bg-purple-50 text-purple-600",
};

/** Analytics card (title, number, label, icon). */
export function WaAnalyticCard({
    title,
    value,
    label,
    icon: Icon,
    tone = "emerald",
}: {
    title: string;
    value: number | string;
    label: string;
    icon: any;
    tone?: "emerald" | "blue" | "violet" | "rose" | "amber" | "purple";
}) {
    return (
        <Card className="border-slate-200/60 shadow-sm bg-white hover:border-emerald-200 transition-all duration-200 group">
            <CardContent className="p-5">
                <div className="flex items-start justify-between">
                    <div className="space-y-1 min-w-0">
                        <p className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">{title}</p>
                        <h3 className="text-2xl font-bold text-slate-900">{value}</h3>
                        <p className="text-xs font-medium text-slate-400">{label}</p>
                    </div>
                    <div className={cn("p-3 rounded-xl transition-transform group-hover:scale-110 duration-200", TONE[tone])}>
                        <Icon className="h-5 w-5" />
                    </div>
                </div>
            </CardContent>
        </Card>
    );
}

export function WaStatusBar({
    label,
    value,
    total,
    color,
}: {
    label: string;
    value: number;
    total: number;
    color: string;
}) {
    const pct = total > 0 ? Math.min(100, (value / total) * 100) : 0;
    return (
        <div className="space-y-1">
            <div className="flex justify-between text-[10px] font-medium text-slate-600">
                <span>{label}</span>
                <span>
                    {value} ({pct.toFixed(1)}%)
                </span>
            </div>
            <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                <div className={cn("h-full", color)} style={{ width: `${pct}%` }} />
            </div>
        </div>
    );
}

export function WaFilterSection({ title, children }: { title: string; children: React.ReactNode }) {
    return (
        <div className="space-y-2">
            <h4 className="text-xs font-bold uppercase text-slate-400">{title}</h4>
            <div className="space-y-1.5">{children}</div>
        </div>
    );
}

export function WaFilterOption({
    id,
    label,
    count,
    checked,
    onCheckedChange,
}: {
    id: string;
    label: string;
    count?: number;
    checked: boolean;
    onCheckedChange: () => void;
}) {
    return (
        <div className="flex items-center gap-2">
            <Checkbox id={id} className="h-3.5 w-3.5 border-border" checked={checked} onCheckedChange={onCheckedChange} />
            <label htmlFor={id} className="text-sm font-medium text-slate-600 cursor-pointer flex-1">
                {label}
            </label>
            {count !== undefined && <span className="text-[10px] font-bold text-slate-400">{count}</span>}
        </div>
    );
}

/** Numbered pagination with the "Showing X to Y of Z" footer used by the CRM tables. */
export function WaPagination({
    currentPage,
    totalPages,
    total,
    pageSize,
    noun = "leads",
    onChange,
}: {
    currentPage: number;
    totalPages: number;
    total: number;
    pageSize: number;
    noun?: string;
    onChange: (page: number) => void;
}) {
    if (total === 0) return null;

    const pageButton = (page: number) => (
        <Button
            key={page}
            variant={currentPage === page ? "default" : "outline"}
            size="sm"
            className={`h-8 w-8 text-xs font-bold ${currentPage === page ? "bg-slate-900 text-white" : "text-slate-600"}`}
            onClick={() => onChange(page)}
        >
            {page}
        </Button>
    );
    const dots = (key: string) => (
        <span key={key} className="flex items-center justify-center w-8 h-8 text-slate-400">
            <MoreHorizontal className="h-4 w-4" />
        </span>
    );

    const items: React.ReactNode[] = [];
    const maxVisible = 5;
    if (totalPages <= maxVisible + 2) {
        for (let i = 1; i <= totalPages; i++) items.push(pageButton(i));
    } else {
        items.push(pageButton(1));
        if (currentPage > 3) items.push(dots("dots-1"));
        const start = Math.max(2, currentPage - 1);
        const end = Math.min(totalPages - 1, currentPage + 1);
        for (let i = start; i <= end; i++) items.push(pageButton(i));
        if (currentPage < totalPages - 2) items.push(dots("dots-2"));
        items.push(pageButton(totalPages));
    }

    return (
        <div className="bg-slate-50 border-t border-border px-4 py-3 flex items-center justify-between gap-3 flex-wrap">
            <div className="text-xs text-slate-500 font-medium">
                Showing <span className="text-slate-900 font-bold">{(currentPage - 1) * pageSize + 1}</span> to{" "}
                <span className="text-slate-900 font-bold">{Math.min(currentPage * pageSize, total)}</span> of{" "}
                <span className="text-slate-900 font-bold">{total}</span> {noun}
            </div>
            {totalPages > 1 && (
                <div className="flex gap-1 items-center">
                    <Button
                        variant="outline"
                        size="sm"
                        className="h-8 w-8 p-0"
                        disabled={currentPage <= 1}
                        onClick={() => onChange(currentPage - 1)}
                    >
                        <ChevronLeft className="h-4 w-4" />
                    </Button>
                    <div className="flex gap-1">{items}</div>
                    <Button
                        variant="outline"
                        size="sm"
                        className="h-8 w-8 p-0"
                        disabled={currentPage >= totalPages}
                        onClick={() => onChange(currentPage + 1)}
                    >
                        <ChevronRight className="h-4 w-4" />
                    </Button>
                </div>
            )}
        </div>
    );
}

/** Reply / delivery status cell: REPLIED | FAILED | SENT, delivery detail and failure code underneath. */
export function WaStatusCell({ lead }: { lead: CampaignWaLead }) {
    const wa = String(lead.whatsappStatus || "").toUpperCase();
    const failed = !lead.hasReplied && (lead.isFailed || wa.includes("FAILED"));
    const failureCat = failed ? lead.failureCategory || getWhatsAppFailureCategory(lead.failureReason) : null;

    let primary = "SENT";
    let primaryClass = "bg-slate-100 text-slate-600 border-border";
    if (lead.hasReplied) {
        primary = "REPLIED";
        primaryClass = "bg-emerald-100 text-emerald-700 border-none";
    } else if (failed) {
        primary = "FAILED";
        primaryClass = "bg-red-50 text-red-700 border-red-100";
    } else if (lead.messagesSentCount === 0 && !wa) {
        primary = "NOT SENT";
        primaryClass = "bg-slate-50 text-slate-400 border-border";
    }

    let secondary: string | null = null;
    let secondaryClass = "";
    if (!failed && !lead.hasReplied) {
        if (wa.includes("READ")) {
            secondary = "READ";
            secondaryClass = "bg-blue-50 text-blue-700 border-blue-100";
        } else if (wa.includes("DELIVERED")) {
            secondary = "DELIVERED";
            secondaryClass = "bg-emerald-50 text-emerald-700 border-emerald-100";
        } else if (wa.includes("BLOCKED")) {
            secondary = "BLOCKED";
            secondaryClass = "bg-amber-50 text-amber-800 border-amber-200";
        }
    }

    return (
        <div className="inline-flex flex-col items-center gap-1" title={lead.failureReason || undefined}>
            <Badge variant="outline" className={cn("text-[10px] font-bold uppercase", primaryClass)}>
                {primary}
            </Badge>
            {secondary && (
                <Badge
                    variant="outline"
                    className={cn("h-5 px-1.5 text-[9px] font-bold uppercase tracking-wider", secondaryClass)}
                >
                    {secondary}
                </Badge>
            )}
            {failed && failureCat && (
                <span
                    className={`text-[9px] font-semibold px-1.5 py-0.5 rounded border whitespace-nowrap ${getWhatsAppFailureBadgeClasses(failureCat)}`}
                    title={lead.failureReason || getWhatsAppFailureLabel(failureCat)}
                >
                    {getWhatsAppFailureShortLabel(failureCat)}
                </span>
            )}
        </div>
    );
}

/** Modal that shows the conversation for one lead. */
export function WaChatDialog({
    open,
    onOpenChange,
    lead,
    loading,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    lead: CampaignWaLead | null;
    loading?: boolean;
}) {
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="max-w-4xl p-4 sm:p-6 h-[90dvh] lg:h-[85dvh] flex flex-col bg-white overflow-hidden">
                <VisuallyHidden.Root>
                    <DialogTitle>{lead ? `WhatsApp Chat with ${lead.fullName}` : "WhatsApp Chat Details"}</DialogTitle>
                    <DialogDescription>Conversation history and lead details</DialogDescription>
                </VisuallyHidden.Root>
                <CampaignWhatsAppChatDetail lead={lead} loading={loading} onClose={() => onOpenChange(false)} />
            </DialogContent>
        </Dialog>
    );
}

export function formatWaDate(value?: string | null): string | null {
    if (!value) return null;
    const d = new Date(value);
    if (isNaN(d.getTime())) return null;
    return d.toLocaleDateString([], { day: "2-digit", month: "short", year: "numeric" });
}
