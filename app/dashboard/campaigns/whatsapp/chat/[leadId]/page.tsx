"use client";

import { use, useEffect, useState } from "react";
import { CampaignWhatsAppChatDetail } from "@/components/dashboard/campaign-whatsapp-chat-detail";
import type { CampaignWaLead } from "@/lib/services/campaign-whatsapp";
import { MessageSquareOff } from "lucide-react";

// Public, shareable WhatsApp chat page (no login needed) — mirrors the voice call share page.
export default function SharedCampaignWhatsAppChatPage({ params }: { params: Promise<{ leadId: string }> }) {
    const { leadId } = use(params);
    const decodedLeadId = decodeURIComponent(leadId);

    const [lead, setLead] = useState<CampaignWaLead | null>(null);
    const [loading, setLoading] = useState(true);
    const [notFound, setNotFound] = useState(false);

    useEffect(() => {
        const fetchLead = async () => {
            setLoading(true);
            setNotFound(false);
            try {
                const res = await fetch(`/api/public/campaign-whatsapp/${encodeURIComponent(decodedLeadId)}`);
                if (res.ok) {
                    const data = await res.json();
                    setLead(data.lead || null);
                    if (!data.lead) setNotFound(true);
                } else {
                    setNotFound(true);
                }
            } catch (err) {
                console.error("Error fetching shared WhatsApp chat:", err);
                setNotFound(true);
            } finally {
                setLoading(false);
            }
        };
        fetchLead();
    }, [decodedLeadId]);

    if (!loading && (notFound || !lead)) {
        return (
            <div className="flex-1 w-full h-[70vh] flex flex-col items-center justify-center gap-3 text-slate-400">
                <MessageSquareOff className="h-12 w-12 opacity-20" />
                <p className="font-medium">This chat could not be found</p>
            </div>
        );
    }

    return (
        <div className="flex-1 w-full h-full p-4 sm:p-6 max-w-5xl mx-auto">
            <CampaignWhatsAppChatDetail lead={lead} loading={loading} isPublic />
        </div>
    );
}
