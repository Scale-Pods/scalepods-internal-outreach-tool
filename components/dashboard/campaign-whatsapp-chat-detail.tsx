"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
    RefreshCw,
    MessageSquare,
    User,
    Bot,
    Link as LinkIcon,
    Copy,
    Check,
    Tag,
    Building,
    CheckCircle2,
    Flame,
    Sparkles,
    AlertTriangle,
} from "lucide-react";
import { CampaignLabel } from "@/components/dashboard/campaign-badge";
import type { CampaignWaLead } from "@/lib/services/campaign-whatsapp";
import { getWhatsAppFailureCategory, getWhatsAppFailureLabel, getWhatsAppFailureBadgeClasses } from "@/lib/whatsapp-failure";

interface CampaignWhatsAppChatDetailProps {
    lead: CampaignWaLead | null;
    onClose?: () => void;
    loading?: boolean;
    /** Read-only shared page: hides the share-link button. */
    isPublic?: boolean;
}

export function CampaignWhatsAppChatDetail({
    lead,
    onClose,
    loading = false,
    isPublic = false,
}: CampaignWhatsAppChatDetailProps) {
    const [copied, setCopied] = useState(false);
    const [linkCopied, setLinkCopied] = useState(false);
    const chatContainerRef = useRef<HTMLDivElement>(null);

    const messages = useMemo(() => {
        if (!lead) return [];
        if (Array.isArray(lead.timeline) && lead.timeline.length > 0) {
            return lead.timeline.filter(m => m && Boolean(m.content && m.content.trim()));
        }
        // Defensive fallback if only raw conversation is present
        if (Array.isArray(lead.conversation)) {
            return lead.conversation
                .filter((m: any) => m && typeof m === 'object' && (m.direction || m.message_text || m.text || m.sender))
                .map((m: any, idx: number) => {
                    const dir = String(m.direction || '').toLowerCase().trim();
                    const sender = String(m.sender || '').toLowerCase().trim();
                    const isBot =
                        dir === 'outbound' ||
                        dir === 'outgoing' ||
                        sender === '917738558481' ||
                        sender.includes('scalepods');
                    return {
                        id: m.id || `conv-${idx}`,
                        type: (isBot ? 'bot' : 'user') as 'bot' | 'user',
                        label: isBot ? 'AI Bot Reply' : 'Customer Reply',
                        content: String(m.message_text || m.text || m.rendered_text || '').trim(),
                        date: m.timestamp || m.attempted_at || null,
                        status: m.status || (isBot ? 'SENT' : null),
                        error: m.error ? String(m.error).trim() : null,
                    };
                })
                .filter(m => Boolean(m.content || m.error));
        }
        return [];
    }, [lead]);

    const incomingCount = useMemo(() => messages.filter(m => m.type === 'user').length, [messages]);
    const outgoingCount = useMemo(() => messages.filter(m => m.type === 'bot').length, [messages]);
    const totalCount = incomingCount + outgoingCount;

    useEffect(() => {
        if (loading || !lead || messages.length === 0) return;
        const raf = requestAnimationFrame(() => {
            if (chatContainerRef.current) {
                chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
            }
        });
        return () => cancelAnimationFrame(raf);
    }, [lead?.id, messages.length, loading]);

    const handleCopyPhone = () => {
        if (!lead?.mobileNumber) return;
        navigator.clipboard.writeText(lead.mobileNumber);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    // Share link is keyed by outreach_leads.id (unique per lead), like the voice call link.
    const handleCopyShareLink = () => {
        if (!lead?.id) return;
        const shareUrl = `${window.location.origin}/dashboard/campaigns/whatsapp/chat/${lead.id}`;
        navigator.clipboard.writeText(shareUrl);
        setLinkCopied(true);
        setTimeout(() => setLinkCopied(false), 2000);
    };

    if (loading) {
        return (
            <div className="h-[500px] flex flex-col items-center justify-center space-y-4 text-slate-400">
                <RefreshCw className="h-8 w-8 animate-spin text-emerald-500" />
                <p className="font-medium text-sm">Fetching conversation timeline...</p>
            </div>
        );
    }

    if (!lead) {
        return (
            <div className="h-[500px] flex flex-col items-center justify-center space-y-4 text-slate-400">
                <MessageSquare className="h-12 w-12 opacity-20" />
                <p className="font-medium">No lead selected</p>
                {onClose && <Button variant="outline" onClick={onClose}>Close</Button>}
            </div>
        );
    }

    return (
        <div className="space-y-4 sm:space-y-6 flex flex-col h-full overflow-y-auto lg:overflow-hidden max-h-[88dvh]">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0 pr-8">
                <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight break-words">{lead.fullName}</h2>
                        {lead.isPositive && (
                            <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200 text-[10px] font-bold uppercase gap-1">
                                <Sparkles className="h-3 w-3" /> Positive Lead
                            </Badge>
                        )}
                        {lead.isPf && (
                            <Badge className="bg-purple-100 text-purple-800 border-purple-200 text-[10px] font-bold uppercase gap-1">
                                <Flame className="h-3 w-3" /> PF Lead
                            </Badge>
                        )}
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-500 mt-1">
                        <span>{lead.mobileNumber || 'No phone'}</span>
                        {lead.companyName && (
                            <>
                                <span>•</span>
                                <span className="font-medium text-slate-700">{lead.companyName}</span>
                            </>
                        )}
                    </div>
                </div>

                <div className="flex flex-wrap items-start gap-2 shrink-0">
                    <CampaignLabel
                        campaignId={lead.campaignId}
                        campaignName={lead.campaignName}
                        alias={lead.campaignAlias}
                        showUnassigned
                    />
                    <Button
                        variant="ghost"
                        size="sm"
                        className={`gap-1.5 text-[10px] font-black uppercase transition-all border shadow-sm ${
                            copied
                                ? 'text-emerald-600 border-emerald-200 bg-emerald-50'
                                : 'text-slate-600 border-slate-200 bg-slate-50 hover:bg-slate-100'
                        }`}
                        onClick={handleCopyPhone}
                    >
                        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        {copied ? 'Phone Copied!' : 'Copy Phone'}
                    </Button>
                    {!isPublic && (
                        <Button
                            variant="ghost"
                            size="sm"
                            className={`gap-1.5 text-[10px] font-black uppercase transition-all border shadow-sm ${
                                linkCopied
                                    ? 'text-emerald-600 border-emerald-200 bg-emerald-50'
                                    : 'text-slate-600 border-slate-200 bg-slate-50 hover:bg-slate-100'
                            }`}
                            onClick={handleCopyShareLink}
                        >
                            {linkCopied ? <Check className="h-3.5 w-3.5" /> : <LinkIcon className="h-3.5 w-3.5" />}
                            {linkCopied ? 'Link Copied!' : 'Share Link'}
                        </Button>
                    )}
                </div>
            </div>

            {/* Main content grid */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6 flex-1 lg:overflow-hidden min-h-0">
                {/* Chat Timeline (Col 1 & 2) */}
                <div className="lg:col-span-2 flex flex-col bg-white border border-border rounded-xl shadow-sm overflow-hidden min-h-[320px] max-h-[55dvh] lg:max-h-none lg:h-full lg:min-h-0">
                    <div className="bg-slate-50/70 border-b border-border p-3 px-4 flex justify-between items-center shrink-0">
                        <div className="flex items-center gap-2">
                            <MessageSquare className="h-4 w-4 text-emerald-600" />
                            <h3 className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                                WhatsApp Conversation
                            </h3>
                        </div>
                        <div className="text-[10px] text-slate-500 font-bold bg-white px-2 py-0.5 rounded border border-border">
                            {totalCount} Messages
                        </div>
                    </div>

                    <div ref={chatContainerRef} className="flex-1 overflow-y-auto p-4 space-y-5 bg-slate-50/20">
                        {messages.length === 0 ? (
                            <div className="h-full flex flex-col items-center justify-center text-slate-300 space-y-2 py-12">
                                <MessageSquare className="h-10 w-10 opacity-20" />
                                <p className="text-sm font-medium">No WhatsApp messages recorded for this lead.</p>
                            </div>
                        ) : (
                            messages.map((msg, idx) => {
                                const isUser = msg.type === 'user';
                                const isFailedMsg = !isUser && (Boolean(msg.error) || String(msg.status || '').toUpperCase().includes('FAILED'));
                                const msgErrorText = msg.error || (isFailedMsg ? lead.failureReason : null);
                                const msgFailureCategory = isFailedMsg ? getWhatsAppFailureCategory(msgErrorText) : null;
                                const tsPill = !isUser && msg.status ? renderStatusPill(String(msg.status)) : null;
                                const formattedDate = formatMessageDate(msg.date);

                                return (
                                    <div
                                        key={msg.id || idx}
                                        className={`flex flex-col ${isUser ? 'items-start' : 'items-end'}`}
                                    >
                                        <div
                                            className={`max-w-[85%] rounded-2xl p-4 shadow-sm transition-all ${
                                                isUser
                                                    ? 'bg-slate-100 text-slate-900 border border-slate-200 rounded-tl-none'
                                                    : isFailedMsg
                                                    ? 'bg-rose-700 text-white rounded-tr-none'
                                                    : 'bg-emerald-600 text-white rounded-tr-none'
                                            }`}
                                        >
                                            <div className="flex items-center justify-between mb-2 gap-3">
                                                <span
                                                    className={`text-[10px] font-bold uppercase tracking-wide flex items-center gap-1 ${
                                                        isUser ? 'text-slate-600' : isFailedMsg ? 'text-rose-100' : 'text-emerald-100'
                                                    }`}
                                                >
                                                    {isUser ? (
                                                        <User className="h-3 w-3" />
                                                    ) : (
                                                        <Bot className="h-3 w-3" />
                                                    )}
                                                    {msg.label}
                                                </span>
                                                {tsPill}
                                            </div>
                                            <p className="text-sm leading-relaxed whitespace-pre-wrap font-sans">
                                                {msg.content}
                                            </p>
                                        </div>
                                        {isFailedMsg && (
                                            <div className="mt-1.5 max-w-[85%] rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 flex items-start gap-2 shadow-xs">
                                                <AlertTriangle className="h-3.5 w-3.5 text-rose-600 shrink-0 mt-0.5" />
                                                <div className="min-w-0 space-y-0.5">
                                                    <div className="font-bold text-[10px] uppercase tracking-wider text-rose-700">
                                                        {getWhatsAppFailureLabel(msgFailureCategory)}
                                                    </div>
                                                    <p className="text-[11px] leading-snug break-words text-rose-900">
                                                        {msgErrorText || "Delivery failed (no detailed Meta error recorded)."}
                                                    </p>
                                                </div>
                                            </div>
                                        )}
                                        {formattedDate && (
                                            <span className="text-[10px] text-slate-400 mt-1 px-1">
                                                {formattedDate}
                                            </span>
                                        )}
                                    </div>
                                );
                            })
                        )}
                    </div>
                </div>

                {/* Sidebar (Col 3) */}
                <div className="lg:col-span-1 space-y-4 lg:overflow-y-auto lg:pr-1 lg:h-full pb-2 sm:pb-4">
                    <Card className="border-border shadow-sm bg-white">
                        <CardContent className="p-4 space-y-4">
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                <User className="h-4 w-4 text-slate-400" /> Lead Information
                            </h3>
                            <div className="space-y-3 text-sm">
                                <div>
                                    <span className="text-[10px] font-bold text-slate-400 uppercase">Mobile Number</span>
                                    <p className="font-medium text-slate-900 mt-0.5">{lead.mobileNumber || '-'}</p>
                                </div>
                                {lead.email && (
                                    <div>
                                        <span className="text-[10px] font-bold text-slate-400 uppercase">Email</span>
                                        <p className="font-medium text-slate-900 mt-0.5 truncate">{lead.email}</p>
                                    </div>
                                )}
                                {lead.companyName && (
                                    <div>
                                        <span className="text-[10px] font-bold text-slate-400 uppercase">Company</span>
                                        <div className="font-medium text-slate-900 mt-0.5 flex items-center gap-1.5">
                                            <Building className="h-3.5 w-3.5 text-slate-400" /> {lead.companyName}
                                        </div>
                                    </div>
                                )}
                                <div>
                                    <span className="text-[10px] font-bold text-slate-400 uppercase">Campaign</span>
                                    <div className="mt-1">
                                        <CampaignLabel
                                            campaignId={lead.campaignId}
                                            campaignName={lead.campaignName}
                                            alias={lead.campaignAlias}
                                            showUnassigned
                                        />
                                    </div>
                                </div>
                                <div>
                                    <span className="text-[10px] font-bold text-slate-400 uppercase">WhatsApp Status</span>
                                    <div className="font-semibold text-xs mt-0.5 flex flex-wrap items-center gap-1.5">
                                        <Badge
                                            variant="outline"
                                            className={`uppercase font-bold text-[10px] ${
                                                lead.isFailed ? 'bg-rose-50 text-rose-700 border-rose-200' : ''
                                            }`}
                                        >
                                            {lead.whatsappStatus || 'None'}
                                        </Badge>
                                        {lead.isFailed && lead.failureCategory && (
                                            <Badge
                                                variant="outline"
                                                className={`text-[10px] font-semibold ${getWhatsAppFailureBadgeClasses(lead.failureCategory)}`}
                                            >
                                                {getWhatsAppFailureLabel(lead.failureCategory)}
                                            </Badge>
                                        )}
                                    </div>
                                    {lead.isFailed && lead.failureReason && (
                                        <div className="mt-2 rounded-lg border border-rose-200 bg-rose-50/70 p-2 text-[11px] text-rose-800 leading-snug break-words">
                                            {lead.failureReason}
                                        </div>
                                    )}
                                </div>
                                {lead.leadClassification && (
                                    <div>
                                        <span className="text-[10px] font-bold text-slate-400 uppercase flex items-center gap-1">
                                            <Tag className="h-3 w-3" /> Classification
                                        </span>
                                        <Badge className="mt-1 bg-amber-50 text-amber-700 border-amber-200 text-[10px] font-bold uppercase block w-fit">
                                            {lead.leadClassification}
                                        </Badge>
                                    </div>
                                )}
                            </div>
                        </CardContent>
                    </Card>

                    <Card className="border-border shadow-sm bg-white">
                        <CardContent className="p-4 space-y-4">
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                                <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Activity Stats
                            </h3>
                            <div className="grid grid-cols-1 gap-2">
                                <StatBox label="Total Messages" value={totalCount} icon={MessageSquare} />
                                <StatBox
                                    label="Incoming Replies"
                                    value={incomingCount}
                                    icon={User}
                                />
                                <StatBox
                                    label="Outgoing Bot Messages"
                                    value={outgoingCount}
                                    icon={Bot}
                                />
                                <StatBox label="Reply Status" value={lead.hasReplied ? 'Replied' : 'No Reply'} icon={CheckCircle2} />
                            </div>
                        </CardContent>
                    </Card>
                </div>
            </div>
        </div>
    );
}

function formatMessageDate(rawDate: string | null | undefined): string {
    if (!rawDate) return '';
    let str = String(rawDate).trim();
    if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(str)) {
        str = str.replace(' ', 'T') + 'Z';
    }
    const d = new Date(str);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleString([], {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
    });
}

function renderStatusPill(status: string) {
    const raw = String(status).toUpperCase();
    let label = 'SENT';
    if (raw.includes('FAILED')) label = 'FAILED';
    else if (raw.includes('BLOCKED')) label = 'BLOCKED';
    else if (raw.includes('READ')) label = 'READ';
    else if (raw.includes('DELIVERED')) label = 'DELIVERED';
    else if (raw.includes('REPLIED')) label = 'REPLIED';

    let cls = 'bg-white/20 text-emerald-50';
    if (label === 'FAILED') cls = 'bg-red-400/40 text-red-100';
    else if (label === 'BLOCKED') cls = 'bg-amber-400/40 text-amber-100';
    else if (label === 'READ') cls = 'bg-blue-400/40 text-blue-100';
    else if (label === 'DELIVERED') cls = 'bg-emerald-500/30 text-emerald-100';
    else if (label === 'REPLIED') cls = 'bg-cyan-400/40 text-cyan-100';

    return (
        <span className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full ${cls}`}>
            ✓✓ {label}
        </span>
    );
}

function StatBox({ label, value, icon: Icon }: any) {
    return (
        <div className="p-2 px-3 bg-slate-50 rounded-lg border border-border flex items-center justify-between">
            <div className="flex items-center gap-2">
                <Icon className="h-3.5 w-3.5 text-slate-400" />
                <span className="text-[10px] text-slate-500 uppercase tracking-wide font-bold">{label}</span>
            </div>
            <span className="text-sm font-bold text-slate-900">{value}</span>
        </div>
    );
}

