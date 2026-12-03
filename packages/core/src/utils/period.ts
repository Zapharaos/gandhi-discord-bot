/**
 * Calendar periods (all-time / year / month) used to filter daily_stats.
 * Everything is UTC, matching daily_stats.day_timestamp (UTC midnight, ms).
 */
export interface Period {
    /** Full year, e.g. 2025. Omit for all-time. */
    year?: number;
    /** Month 1-12. Only meaningful together with year. */
    month?: number;
}

export interface PeriodRange {
    /** Inclusive lower bound (UTC midnight of the first day), or undefined for all-time. */
    from?: number;
    /** Inclusive upper bound (UTC midnight of the last day), or undefined for all-time. */
    to?: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function isValidPeriod(p: Period): boolean {
    if (p.year === undefined) return p.month === undefined;
    if (!Number.isInteger(p.year) || p.year < 2000 || p.year > 9999) return false;
    if (p.month === undefined) return true;
    return Number.isInteger(p.month) && p.month >= 1 && p.month <= 12;
}

/** Converts a period to inclusive [from, to] day_timestamp bounds. */
export function periodToRange(p: Period): PeriodRange {
    if (p.year === undefined) return {};
    if (p.month === undefined) {
        return {
            from: Date.UTC(p.year, 0, 1),
            to: Date.UTC(p.year + 1, 0, 1) - DAY_MS,
        };
    }
    return {
        from: Date.UTC(p.year, p.month - 1, 1),
        to: Date.UTC(p.year, p.month, 1) - DAY_MS,
    };
}

/** The period immediately before the given one (previous year / previous month). */
export function previousPeriod(p: Period): Period | null {
    if (p.year === undefined) return null;
    if (p.month === undefined) return { year: p.year - 1 };
    return p.month === 1 ? { year: p.year - 1, month: 12 } : { year: p.year, month: p.month - 1 };
}

/** UTC month (1-12) of a day timestamp. */
export function monthOf(dayTs: number): number {
    return new Date(dayTs).getUTCMonth() + 1;
}

/** UTC year of a day timestamp. */
export function yearOf(dayTs: number): number {
    return new Date(dayTs).getUTCFullYear();
}

/** All years between two timestamps (inclusive), newest first. */
export function yearsBetween(minTs: number | null | undefined, maxTs: number | null | undefined): number[] {
    if (!minTs || !maxTs) return [];
    const out: number[] = [];
    for (let y = yearOf(maxTs); y >= yearOf(minTs); y--) out.push(y);
    return out;
}
