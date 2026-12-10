import { subDays, startOfDay, endOfDay } from "date-fns";

/** Default window for every Campaigns screen / API when no range is supplied. */
export const DEFAULT_CAMPAIGN_RANGE_DAYS = 7;

export interface ResolvedCampaignRange {
    /** ISO start (inclusive). Always set. */
    from: string;
    /** ISO end (inclusive). Always set. */
    to: string;
    /** True when the caller supplied no usable range and the default was applied. */
    isDefault: boolean;
}

function parse(value: string | null | undefined): Date | null {
    if (!value) return null;
    const d = new Date(value);
    return isNaN(d.getTime()) ? null : d;
}

/**
 * Single source of truth for the Campaigns date filter, usable from server
 * components and route handlers. If `from`/`to` are missing or invalid the
 * range falls back to the last 7 days, so no query ever scans all-time data
 * by accident.
 */
export function resolveCampaignRange(
    from?: string | null,
    to?: string | null
): ResolvedCampaignRange {
    const parsedFrom = parse(from);
    const parsedTo = parse(to);

    if (parsedFrom || parsedTo) {
        const start = parsedFrom ?? subDays(parsedTo!, DEFAULT_CAMPAIGN_RANGE_DAYS);
        const end = parsedTo ?? new Date();
        // Guard against a reversed range.
        const [a, b] = start <= end ? [start, end] : [end, start];
        return {
            from: startOfDay(a).toISOString(),
            to: endOfDay(b).toISOString(),
            isDefault: false,
        };
    }

    const today = new Date();
    return {
        from: startOfDay(subDays(today, DEFAULT_CAMPAIGN_RANGE_DAYS)).toISOString(),
        to: endOfDay(today).toISOString(),
        isDefault: true,
    };
}

/** Convenience for route handlers: reads `from` / `to` off a URLSearchParams. */
export function resolveCampaignRangeFromParams(params: URLSearchParams): ResolvedCampaignRange {
    return resolveCampaignRange(params.get("from"), params.get("to"));
}
