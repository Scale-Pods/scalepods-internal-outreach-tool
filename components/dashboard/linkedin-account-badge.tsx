import { Badge } from "@/components/ui/badge";
import { getAccountMeta, getBatchLabel, type DataBatch } from "@/lib/services/linkedin-sheets";

const COLOR_CLASSES: Record<string, string> = {
    blue: "bg-blue-50 text-blue-700 border-blue-200",
    violet: "bg-violet-50 text-violet-700 border-violet-200",
    emerald: "bg-emerald-50 text-emerald-700 border-emerald-200",
    amber: "bg-amber-50 text-amber-700 border-amber-200",
    cyan: "bg-cyan-50 text-cyan-700 border-cyan-200",
    slate: "bg-slate-100 text-slate-500 border-slate-200",
};

export function accountColorClasses(color: string) {
    return COLOR_CLASSES[color] || COLOR_CLASSES.slate;
}

export function LinkedInAccountBadge({ accountId, className = "" }: { accountId: string | null | undefined; className?: string }) {
    const meta = getAccountMeta(accountId);
    return (
        <Badge variant="outline" className={`text-[9px] font-bold px-1.5 py-0.5 whitespace-nowrap ${accountColorClasses(meta.color)} ${className}`}>
            {meta.name}
        </Badge>
    );
}

const BATCH_CLASSES: Record<DataBatch, string> = {
    old: "bg-amber-50 text-amber-700 border-amber-200",
    new: "bg-teal-50 text-teal-700 border-teal-200",
    new_1: "bg-indigo-50 text-indigo-700 border-indigo-200",
    us_ecom: "bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200",
};

/** Text color of a selected batch filter button. */
export const BATCH_ACTIVE_TEXT: Record<DataBatch, string> = {
    old: "text-amber-700",
    new: "text-teal-700",
    new_1: "text-indigo-700",
    us_ecom: "text-fuchsia-700",
};

export function batchColorClasses(batch: DataBatch) {
    return BATCH_CLASSES[batch] || BATCH_CLASSES.old;
}

export function LinkedInBatchBadge({ batch, className = "" }: { batch: DataBatch; className?: string }) {
    return (
        <Badge variant="outline" className={`text-[9px] font-bold uppercase px-1.5 py-0.5 whitespace-nowrap ${batchColorClasses(batch)} ${className}`}>
            {getBatchLabel(batch)}
        </Badge>
    );
}
