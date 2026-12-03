/**
 * "Wrapped" — a yearly recap computed from daily_stats rows (UTC days).
 * Pure functions shared by the bot (/wrapped) and the web API.
 */
import { periodToRange } from '../utils/period';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Minimal daily_stats shape needed (ms durations, UTC-midnight day). */
export interface WrappedDayRow {
    user_id: string;
    guild_id?: string;
    day_timestamp: number;
    time_connected: number;
    time_muted: number;
    time_deafened: number;
    time_screen_sharing: number;
    time_camera: number;
}

export type WrappedStat = 'time_muted' | 'time_deafened' | 'time_screen_sharing' | 'time_camera';
export const WRAPPED_STATS: readonly WrappedStat[] = ['time_muted', 'time_deafened', 'time_screen_sharing', 'time_camera'];

export type WrappedPersona =
    | 'star' // camera
    | 'streamer' // screen sharing
    | 'listener' // muted
    | 'hermit' // deafened
    | 'weekend_warrior'
    | 'night_owl_marathoner' // very long days
    | 'regular' // many active days
    | 'chatterbox'; // default

export interface UserWrapped {
    year: number;
    userId: string;
    totalConnected: number;
    activeDays: number;
    /** Share (0-1) of connected time per state. */
    breakdown: Record<WrappedStat, number>;
    totals: Record<WrappedStat, number>;
    /** 12 monthly connected totals (index 0 = January). */
    months: number[];
    topMonth: number | null; // 1-12
    /** 0 = Sunday ... 6 = Saturday. */
    topWeekday: number | null;
    weekdays: number[];
    recordDay: { day: number; time: number } | null;
    longestStreak: number;
    rank: number | null;
    memberCount: number;
    /** Fraction of members (0-1) the user is ahead of or level with; null when unranked. */
    topPercent: number | null;
    persona: WrappedPersona;
    /** Relative change vs previous year's connected time, null without history. */
    vsPreviousYear: number | null;
    /** Global wrapped only: connected time per server, biggest first. */
    servers?: { guildId: string; value: number }[];
}

export interface GuildWrappedMember {
    userId: string;
    value: number;
}

export interface GuildWrapped {
    year: number;
    totalConnected: number;
    activeMembers: number;
    activeDays: number;
    months: number[];
    topMonth: number | null;
    topWeekday: number | null;
    busiestDay: { day: number; time: number } | null;
    top: GuildWrappedMember[];
    champions: Partial<Record<WrappedStat, GuildWrappedMember>>;
    vsPreviousYear: number | null;
}

function inYear(rows: WrappedDayRow[], year: number): WrappedDayRow[] {
    const { from, to } = periodToRange({ year });
    return rows.filter((r) => r.day_timestamp >= from! && r.day_timestamp <= to!);
}

function argmax(values: number[]): number | null {
    let best = -1;
    let bestVal = 0;
    values.forEach((v, i) => {
        if (v > bestVal) {
            bestVal = v;
            best = i;
        }
    });
    return best < 0 ? null : best;
}

function change(current: number, previous: number): number | null {
    return previous > 0 ? (current - previous) / previous : null;
}

/** Longest run of consecutive UTC days present in the (sorted or not) list. */
export function longestStreak(days: number[]): number {
    const sorted = [...new Set(days)].sort((a, b) => a - b);
    let best = 0;
    let run = 0;
    let prev: number | null = null;
    for (const d of sorted) {
        run = prev !== null && d - prev === DAY_MS ? run + 1 : 1;
        best = Math.max(best, run);
        prev = d;
    }
    return best;
}

function pickPersona(
    totalConnected: number,
    breakdown: Record<WrappedStat, number>,
    weekdays: number[],
    activeDays: number,
    recordTime: number,
): WrappedPersona {
    if (totalConnected <= 0) return 'chatterbox';
    if (breakdown.time_camera >= 0.25) return 'star';
    if (breakdown.time_screen_sharing >= 0.25) return 'streamer';
    if (breakdown.time_deafened >= 0.3) return 'hermit';
    if (breakdown.time_muted >= 0.4) return 'listener';
    const weekend = weekdays[0] + weekdays[6];
    if (weekend / totalConnected >= 0.5) return 'weekend_warrior';
    if (recordTime >= 10 * 60 * 60 * 1000) return 'night_owl_marathoner';
    if (activeDays >= 150) return 'regular';
    return 'chatterbox';
}

function aggregate(rows: WrappedDayRow[]) {
    const months = new Array<number>(12).fill(0);
    const weekdays = new Array<number>(7).fill(0);
    const byDay = new Map<number, number>();
    const totals = Object.fromEntries(WRAPPED_STATS.map((s) => [s, 0])) as Record<WrappedStat, number>;
    let totalConnected = 0;
    for (const r of rows) {
        const c = Number(r.time_connected) || 0;
        totalConnected += c;
        const d = new Date(r.day_timestamp);
        months[d.getUTCMonth()] += c;
        weekdays[d.getUTCDay()] += c;
        byDay.set(r.day_timestamp, (byDay.get(r.day_timestamp) ?? 0) + c);
        for (const s of WRAPPED_STATS) totals[s] += Number(r[s]) || 0;
    }
    let busiest: { day: number; time: number } | null = null;
    for (const [day, time] of byDay) {
        if (time > 0 && (!busiest || time > busiest.time)) busiest = { day, time };
    }
    const activeDays = [...byDay.values()].filter((t) => t > 0).length;
    return { months, weekdays, byDay, totals, totalConnected, busiest, activeDays };
}

function totalsByUser(rows: WrappedDayRow[], stat: 'time_connected' | WrappedStat): Map<string, number> {
    const out = new Map<string, number>();
    for (const r of rows) out.set(r.user_id, (out.get(r.user_id) ?? 0) + (Number(r[stat]) || 0));
    return out;
}

/**
 * @param guildRows every member's daily rows of the guild covering `year` and `year - 1`.
 * @param rankableUserIds users allowed in the ranking (non-private); the target user is always ranked for themself.
 */
export function computeUserWrapped(
    userId: string,
    guildRows: WrappedDayRow[],
    year: number,
    rankableUserIds?: Set<string>,
): UserWrapped {
    const yearRows = inYear(guildRows, year);
    const mine = yearRows.filter((r) => r.user_id === userId);
    const agg = aggregate(mine);

    const breakdown = Object.fromEntries(
        WRAPPED_STATS.map((s) => [s, agg.totalConnected > 0 ? agg.totals[s] / agg.totalConnected : 0]),
    ) as Record<WrappedStat, number>;

    const connectedByUser = totalsByUser(yearRows, 'time_connected');
    const ranked = [...connectedByUser.entries()]
        .filter(([id, v]) => v > 0 && (id === userId || !rankableUserIds || rankableUserIds.has(id)))
        .sort((a, b) => b[1] - a[1]);
    const idx = ranked.findIndex(([id]) => id === userId);
    const rank = idx >= 0 ? idx + 1 : null;
    const memberCount = ranked.length;
    const topPercent = rank !== null ? rank / memberCount : null;

    const prevTotal = inYear(guildRows, year - 1)
        .filter((r) => r.user_id === userId)
        .reduce((s, r) => s + (Number(r.time_connected) || 0), 0);

    const activeDayList = [...agg.byDay.entries()].filter(([, t]) => t > 0).map(([d]) => d);

    return {
        year,
        userId,
        totalConnected: agg.totalConnected,
        activeDays: agg.activeDays,
        breakdown,
        totals: agg.totals,
        months: agg.months,
        topMonth: argmax(agg.months) !== null ? argmax(agg.months)! + 1 : null,
        topWeekday: argmax(agg.weekdays),
        weekdays: agg.weekdays,
        recordDay: agg.busiest,
        longestStreak: longestStreak(activeDayList),
        rank,
        memberCount,
        topPercent,
        persona: pickPersona(agg.totalConnected, breakdown, agg.weekdays, agg.activeDays, agg.busiest?.time ?? 0),
        vsPreviousYear: change(agg.totalConnected, prevTotal),
    };
}

/**
 * @param guildRows every member's daily rows covering `year` and `year - 1`.
 * @param listableUserIds users that may be named in top/champions (non-private). Totals count everyone.
 */
export function computeGuildWrapped(
    guildRows: WrappedDayRow[],
    year: number,
    listableUserIds?: Set<string>,
    topN = 5,
): GuildWrapped {
    const yearRows = inYear(guildRows, year);
    const agg = aggregate(yearRows);
    const listable = (id: string) => !listableUserIds || listableUserIds.has(id);

    const leaderboard = (stat: 'time_connected' | WrappedStat) =>
        [...totalsByUser(yearRows, stat).entries()]
            .filter(([id, v]) => v > 0 && listable(id))
            .sort((a, b) => b[1] - a[1])
            .map(([userId, value]) => ({ userId, value }));

    const champions: Partial<Record<WrappedStat, GuildWrappedMember>> = {};
    for (const s of WRAPPED_STATS) {
        const first = leaderboard(s)[0];
        if (first) champions[s] = first;
    }

    const activeMembers = [...totalsByUser(yearRows, 'time_connected').values()].filter((v) => v > 0).length;
    const prevTotal = inYear(guildRows, year - 1).reduce((s, r) => s + (Number(r.time_connected) || 0), 0);
    const topMonthIdx = argmax(agg.months);

    return {
        year,
        totalConnected: agg.totalConnected,
        activeMembers,
        activeDays: agg.activeDays,
        months: agg.months,
        topMonth: topMonthIdx !== null ? topMonthIdx + 1 : null,
        topWeekday: argmax(agg.weekdays),
        busiestDay: agg.busiest,
        top: leaderboard('time_connected').slice(0, topN),
        champions,
        vsPreviousYear: change(agg.totalConnected, prevTotal),
    };
}

/**
 * Cross-server recap: the user's rows of every guild summed per day. No ranking
 * (servers are not comparable); instead lists the time spent on each server.
 * @param userRows the user's daily rows (any guild) covering `year` and `year - 1`.
 */
export function computeGlobalUserWrapped(userId: string, userRows: WrappedDayRow[], year: number): UserWrapped {
    const mine = userRows.filter((r) => r.user_id === userId);
    const byDay = new Map<number, WrappedDayRow>();
    for (const r of mine) {
        const acc = byDay.get(r.day_timestamp);
        if (!acc) {
            byDay.set(r.day_timestamp, { ...r, guild_id: undefined });
            continue;
        }
        acc.time_connected = Number(acc.time_connected) + Number(r.time_connected);
        for (const s of WRAPPED_STATS) acc[s] = Number(acc[s]) + Number(r[s]);
    }
    const w = computeUserWrapped(userId, [...byDay.values()], year);

    const perGuild = new Map<string, number>();
    for (const r of inYear(mine, year)) {
        if (!r.guild_id) continue;
        perGuild.set(r.guild_id, (perGuild.get(r.guild_id) ?? 0) + (Number(r.time_connected) || 0));
    }
    return {
        ...w,
        rank: null,
        memberCount: 0,
        topPercent: null,
        servers: [...perGuild.entries()]
            .filter(([, v]) => v > 0)
            .sort((a, b) => b[1] - a[1])
            .map(([guildId, value]) => ({ guildId, value })),
    };
}
