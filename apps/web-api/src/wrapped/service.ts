import {
    computeGuildWrapped,
    computeUserWrapped,
    type GuildWrapped,
    type UserWrapped,
    type WrappedDayRow,
} from '@gandhi/core/services/wrapped';
import { periodToRange } from '@gandhi/core/utils/period';
import { getDb } from '../db';
import { getGuildDailyStatsRows, getUsersByIds } from '../stats/queries';
import { avatarUrl } from '../ranking/service';

export interface NamedMember {
    userId: string;
    value: number;
    name: string | null;
    avatar: string | null;
}

export type GuildWrappedResponse = Omit<GuildWrapped, 'top' | 'champions'> & {
    top: NamedMember[];
    champions: Partial<Record<keyof GuildWrapped['champions'], NamedMember>>;
};

// Past years are immutable: cache them (keyed by scope), recompute the current one.
const CACHE_TTL_MS = 60 * 60 * 1000;
const cache = new Map<string, { at: number; value: unknown }>();

async function cached<T>(key: string, year: number, compute: () => Promise<T>): Promise<T> {
    if (year >= new Date().getUTCFullYear()) return compute();
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value as T;
    const value = await compute();
    cache.set(key, { at: Date.now(), value });
    if (cache.size > 500) cache.delete(cache.keys().next().value!);
    return value;
}

/** Daily rows of the guild for `year` and the previous one (for the YoY comparison). */
async function loadRows(guildId: string, year: number): Promise<WrappedDayRow[]> {
    const from = periodToRange({ year: year - 1 }).from;
    const to = periodToRange({ year }).to;
    return (await getGuildDailyStatsRows(guildId, from, to)) as unknown as WrappedDayRow[];
}

/** Members that may be itemised: opted into stats and not private. */
async function listableUserIds(guildId: string): Promise<Set<string>> {
    const rows = await getDb()
        .selectFrom('user_stats')
        .select(['user_id', 'private', 'stats'])
        .where('guild_id', '=', guildId)
        .execute();
    return new Set(
        rows
            .filter((r) => (r.private as unknown as number | null) !== 1 && (r.stats as unknown as number | null) !== 0)
            .map((r) => r.user_id as string),
    );
}

export function getUserWrapped(guildId: string, userId: string, year: number): Promise<UserWrapped> {
    return cached(`u:${guildId}:${userId}:${year}`, year, async () => {
        const [rows, listable] = await Promise.all([loadRows(guildId, year), listableUserIds(guildId)]);
        return computeUserWrapped(userId, rows, year, listable);
    });
}

export function getGuildWrapped(guildId: string, year: number): Promise<GuildWrappedResponse> {
    return cached(`g:${guildId}:${year}`, year, async () => {
        const [rows, listable] = await Promise.all([loadRows(guildId, year), listableUserIds(guildId)]);
        const w = computeGuildWrapped(rows, year, listable);
        const ids = [...new Set([...w.top.map((m) => m.userId), ...Object.values(w.champions).map((m) => m!.userId)])];
        const idents = await getUsersByIds(ids);
        const named = (m: { userId: string; value: number }): NamedMember => {
            const id = idents.get(m.userId);
            return { ...m, name: id?.globalName || id?.username || null, avatar: avatarUrl(m.userId, id?.avatar ?? null) };
        };
        return {
            ...w,
            top: w.top.map(named),
            champions: Object.fromEntries(Object.entries(w.champions).map(([k, m]) => [k, named(m!)])),
        };
    });
}
