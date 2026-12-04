import {
    computeGlobalUserWrapped,
    computeGuildWrapped,
    computeUserWrapped,
    type GuildWrapped,
    type UserWrapped,
    type WrappedDayRow,
} from '@gandhi/core/services/wrapped';
import { periodToRange } from '@gandhi/core/utils/period';
import { getDb } from '../db';
import { getDailyStatsRows, getGuildDailyStatsRows, getUsersByIds } from '../stats/queries';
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

export type UserWrappedResponse = UserWrapped & {
    /** Servers (visible to the user) where they were active this year. 1 => same as the global recap. */
    serverCount: number;
};

/** Distinct visible servers where the user has connected time in `year`. */
async function activeServerIds(userId: string, year: number, visible: Set<string>): Promise<string[]> {
    const { from, to } = periodToRange({ year });
    const rows = await getDailyStatsRows(userId, undefined, from, to);
    const ids = new Set<string>();
    for (const r of rows as unknown as WrappedDayRow[]) {
        if (r.guild_id && visible.has(r.guild_id) && Number(r.time_connected) > 0) ids.add(r.guild_id);
    }
    return [...ids];
}

export function getUserWrapped(
    guildId: string,
    userId: string,
    year: number,
    visibleGuildIds: Set<string>,
): Promise<UserWrappedResponse> {
    return cached(`u:${guildId}:${userId}:${year}`, year, async () => {
        const [rows, listable, servers] = await Promise.all([
            loadRows(guildId, year),
            listableUserIds(guildId),
            activeServerIds(userId, year, visibleGuildIds),
        ]);
        return { ...computeUserWrapped(userId, rows, year, listable), serverCount: servers.length };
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

export interface WrappedServer {
    guildId: string;
    value: number;
    name: string | null;
    icon: string | null;
}

export type GlobalWrappedResponse = Omit<UserWrapped, 'servers'> & { servers: WrappedServer[] };

/** Cross-server recap of one user. `guilds` names/icons the servers the user can see. */
export function getGlobalUserWrapped(
    userId: string,
    year: number,
    guilds: { id: string; name: string | null; icon: string | null }[],
): Promise<GlobalWrappedResponse> {
    return cached(`gu:${userId}:${year}`, year, async () => {
        const visible = new Map(guilds.map((g) => [g.id, g]));
        const from = periodToRange({ year: year - 1 }).from;
        const to = periodToRange({ year }).to;
        const rows = ((await getDailyStatsRows(userId, undefined, from, to)) as unknown as WrappedDayRow[]).filter(
            (r) => !r.guild_id || visible.has(r.guild_id),
        );
        const w = computeGlobalUserWrapped(userId, rows, year);
        // Single server: the global recap *is* the server recap, so carry its ranking.
        if (w.servers?.length === 1) {
            const guildId = w.servers[0].guildId;
            const [guildRows, listable] = await Promise.all([loadRows(guildId, year), listableUserIds(guildId)]);
            const local = computeUserWrapped(userId, guildRows, year, listable);
            w.rank = local.rank;
            w.memberCount = local.memberCount;
            w.topPercent = local.topPercent;
        }
        return {
            ...w,
            servers: (w.servers ?? []).map((s) => ({
                ...s,
                name: visible.get(s.guildId)?.name ?? null,
                icon: visible.get(s.guildId)?.icon ?? null,
            })),
        };
    });
}
