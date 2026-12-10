"use client";

import { useMemo, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DateRangePicker } from "@/components/ui/date-range-picker";
import { useCampaignDateRange } from "@/context/CampaignDateContext";

/**
 * Presentation-only island. The server decides which range is active (URL
 * `from`/`to`, else last 7 days) and passes it in; picking a new range just
 * rewrites the URL, which makes the server component re-render with fresh data.
 * No data is fetched on the client.
 */
export function CampaignDateFilter({ from, to }: { from: string; to: string }) {
    const router = useRouter();
    const { setDateRange } = useCampaignDateRange();
    const [pending, startTransition] = useTransition();

    const value = useMemo(() => ({ from: new Date(from), to: new Date(to) }), [from, to]);

    return (
        <>
            <div className="flex-1 sm:flex-initial min-w-[200px]">
                <DateRangePicker
                    value={value}
                    onUpdate={({ range, label }) => startTransition(() => setDateRange(range, label))}
                />
            </div>
            <Button
                variant="outline"
                size="sm"
                onClick={() => startTransition(() => router.refresh())}
                disabled={pending}
                className="gap-2 h-10 px-4 shrink-0"
            >
                <RefreshCw className={`h-4 w-4 ${pending ? "animate-spin" : ""}`} /> Refresh
            </Button>
        </>
    );
}
