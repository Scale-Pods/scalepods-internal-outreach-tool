export type WhatsAppFailureCategory =
    | 'healthy_ecosystem'   // Meta 131049
    | 'undeliverable'       // Meta 131026 (Not on WhatsApp / unreachable)
    | 'parameter_error'     // Bad request / parameter / template mismatch
    | 'other';

export function getWhatsAppFailureCategory(errorText?: string | null): WhatsAppFailureCategory {
    const s = (errorText || '').toLowerCase();
    if (s.includes('131049') || s.includes('healthy ecosystem')) return 'healthy_ecosystem';
    if (s.includes('131026') || s.includes('undeliverable')) return 'undeliverable';
    if (s.includes('bad request') || s.includes('parameter') || s.includes('132018')) return 'parameter_error';
    return 'other';
}

export function getWhatsAppFailureLabel(category?: WhatsAppFailureCategory | null): string {
    switch (category) {
        case 'healthy_ecosystem':
            return 'Healthy Ecosystem (131049)';
        case 'undeliverable':
            return 'Undeliverable (131026)';
        case 'parameter_error':
            return 'Parameter Error';
        case 'other':
            return 'Other Error';
        default:
            return 'Failed';
    }
}

export function getWhatsAppFailureShortLabel(category?: WhatsAppFailureCategory | null): string {
    switch (category) {
        case 'healthy_ecosystem':
            return '131049 · Healthy Eco';
        case 'undeliverable':
            return '131026 · Undeliverable';
        case 'parameter_error':
            return 'Parameter Error';
        case 'other':
            return 'Other Error';
        default:
            return 'Failed';
    }
}

export function getWhatsAppFailureBadgeClasses(category?: WhatsAppFailureCategory | null): string {
    switch (category) {
        case 'healthy_ecosystem':
            return 'bg-amber-50 text-amber-800 border-amber-200';
        case 'undeliverable':
            return 'bg-rose-50 text-rose-700 border-rose-200';
        case 'parameter_error':
            return 'bg-orange-50 text-orange-700 border-orange-200';
        default:
            return 'bg-red-50 text-red-700 border-red-200';
    }
}

export function getWhatsAppFailureSortRank(category?: WhatsAppFailureCategory | null): number {
    switch (category) {
        case 'healthy_ecosystem':
            return 1;
        case 'undeliverable':
            return 2;
        case 'parameter_error':
            return 3;
        case 'other':
            return 4;
        default:
            return 5;
    }
}
