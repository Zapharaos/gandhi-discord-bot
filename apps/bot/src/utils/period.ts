import {ChatInputCommandInteraction} from "discord.js";
import {isValidPeriod, Period, periodToRange} from "@gandhi/core/utils/period";
import {DailyStatsModel} from "@gandhi/core/models/database/daily_stats";
import {StartTimestampsModel, StatKey as StartStatKey} from "@gandhi/core/models/database/start_timestamps";
import {DailyStatsController} from "@controllers/daily-stats";
import {StartTimestampsController} from "@controllers/start-timestamps";

export const TIME_STATS = [
    'time_connected',
    'time_muted',
    'time_deafened',
    'time_screen_sharing',
    'time_camera',
] as const;
export type TimeStat = (typeof TIME_STATS)[number];
export type PeriodTotals = Record<TimeStat, number>;

const MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
];

export function isTimeStat(stat: string): stat is TimeStat {
    return (TIME_STATS as readonly string[]).includes(stat);
}

export function emptyTotals(): PeriodTotals {
    return {time_connected: 0, time_muted: 0, time_deafened: 0, time_screen_sharing: 0, time_camera: 0};
}

export interface PeriodOptions {
    period: Period;
    from?: number;
    to?: number;
    /** Human label, e.g. "2025" or "March 2025"; null for all-time. */
    label: string | null;
}

/**
 * Reads the optional `year` / `month` options of a command.
 * Returns an error message when the combination is invalid.
 */
export function readPeriodOptions(intr: ChatInputCommandInteraction): PeriodOptions | { error: string } {
    const year = intr.options.getInteger('year') ?? undefined;
    const month = intr.options.get('month') ? intr.options.getInteger('month') ?? undefined : undefined;
    const period: Period = {year, month};
    if (month !== undefined && year === undefined) {
        return {error: 'The `month` option requires a `year`.'};
    }
    if (!isValidPeriod(period)) {
        return {error: 'Invalid period.'};
    }
    const {from, to} = periodToRange(period);
    return {period, from, to, label: periodLabel(period)};
}

export function periodLabel(p: Period): string | null {
    if (p.year === undefined) return null;
    return p.month !== undefined ? `${MONTHS[p.month - 1]} ${p.year}` : `${p.year}`;
}

/**
 * Time stat totals per user inside [from, to]: stored daily_stats plus the
 * ongoing live sessions split across the days they span. Scoped to one guild
 * and/or one user. Keyed by user id (summed across guilds when unscoped).
 */
export async function getPeriodTotalsByUser(
    filter: { guildID?: string; userID?: string },
    from: number,
    to: number,
    now: number = Date.now(),
): Promise<Map<string, PeriodTotals>> {
    const [sums, activeRows] = await Promise.all([
        DailyStatsController.getPeriodSums(filter, from, to),
        StartTimestampsController.getActiveRows(filter),
    ]);

    const byUser = new Map<string, PeriodTotals>();
    const get = (userId: string): PeriodTotals => {
        let t = byUser.get(userId);
        if (!t) {
            t = emptyTotals();
            byUser.set(userId, t);
        }
        return t;
    };

    for (const row of sums) {
        if (!row.user_id) continue;
        const t = get(row.user_id);
        for (const stat of TIME_STATS) {
            t[stat] += Number((row as unknown as Record<string, unknown>)[stat] ?? 0);
        }
    }

    for (const row of activeRows) {
        if (!row.user_id) continue;
        const start = StartTimestampsModel.fromStartTimestamps(row);
        if (!start.isActive()) continue;
        const t = get(row.user_id);
        for (const stat of TIME_STATS) {
            const col = StartTimestampsModel.getColNameFromUserStat(stat);
            const key: StartStatKey | null = col ? StartTimestampsModel.getStatKey(col) : null;
            for (const [day, model] of DailyStatsModel.fromStartTimestamps(start, key, now)) {
                if (day < from || day > to) continue;
                t[stat] += model[stat];
            }
        }
    }

    return byUser;
}
