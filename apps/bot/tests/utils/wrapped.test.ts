import {
    computeGlobalUserWrapped,
    computeGuildWrapped,
    computeUserWrapped,
    longestStreak,
    type WrappedDayRow,
} from '@gandhi/core/services/wrapped';

const H = 60 * 60 * 1000;
const day = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);
const row = (user: string, ts: number, connected: number, extra: Partial<WrappedDayRow> = {}): WrappedDayRow => ({
    user_id: user,
    day_timestamp: ts,
    time_connected: connected,
    time_muted: 0,
    time_deafened: 0,
    time_screen_sharing: 0,
    time_camera: 0,
    ...extra,
});

describe('wrapped', () => {
    it('longestStreak spans month boundaries', () => {
        expect(longestStreak([day(2025, 1, 30), day(2025, 1, 31), day(2025, 2, 1), day(2025, 2, 5)])).toBe(3);
        expect(longestStreak([])).toBe(0);
    });

    it('ignores rows outside the UTC year', () => {
        const rows = [row('a', day(2024, 12, 31), 5 * H), row('a', day(2025, 1, 1), 2 * H), row('a', day(2026, 1, 1), 9 * H)];
        const w = computeUserWrapped('a', rows, 2025);
        expect(w.totalConnected).toBe(2 * H);
        expect(w.activeDays).toBe(1);
        expect(w.topMonth).toBe(1);
        expect(w.vsPreviousYear).toBeCloseTo(-0.6);
    });

    it('handles an empty year', () => {
        const w = computeUserWrapped('a', [], 2025);
        expect(w.totalConnected).toBe(0);
        expect(w.rank).toBeNull();
        expect(w.topMonth).toBeNull();
        expect(w.vsPreviousYear).toBeNull();
        expect(w.persona).toBe('chatterbox');
    });

    it('ranks and picks a persona', () => {
        const rows = [
            row('a', day(2025, 3, 4), 4 * H, { time_camera: 2 * H }),
            row('b', day(2025, 3, 4), 8 * H),
            row('c', day(2025, 3, 4), 1 * H),
        ];
        const w = computeUserWrapped('a', rows, 2025);
        expect(w.rank).toBe(2);
        expect(w.memberCount).toBe(3);
        expect(w.persona).toBe('star');
        expect(w.breakdown.time_camera).toBeCloseTo(0.5);
    });

    it('guild wrapped hides non-listable members but counts them', () => {
        const rows = [
            row('a', day(2025, 5, 3), 4 * H, { time_screen_sharing: H }),
            row('priv', day(2025, 5, 3), 9 * H, { time_screen_sharing: 5 * H }),
        ];
        const g = computeGuildWrapped(rows, 2025, new Set(['a']));
        expect(g.totalConnected).toBe(13 * H);
        expect(g.activeMembers).toBe(2);
        expect(g.top.map((m) => m.userId)).toEqual(['a']);
        expect(g.champions.time_screen_sharing?.userId).toBe('a');
        expect(g.busiestDay).toEqual({ day: day(2025, 5, 3), time: 13 * H });
    });

    it('global wrapped sums servers per day', () => {
        const rows = [
            { ...row('a', day(2025, 2, 1), 2 * H), guild_id: 'g1' },
            { ...row('a', day(2025, 2, 1), 3 * H), guild_id: 'g2' },
            { ...row('a', day(2025, 2, 2), 1 * H), guild_id: 'g2' },
        ];
        const w = computeGlobalUserWrapped('a', rows, 2025);
        expect(w.totalConnected).toBe(6 * H);
        expect(w.recordDay).toEqual({ day: day(2025, 2, 1), time: 5 * H });
        expect(w.longestStreak).toBe(2);
        expect(w.rank).toBeNull();
        expect(w.servers).toEqual([{ guildId: 'g2', value: 4 * H }, { guildId: 'g1', value: 2 * H }]);
    });
});
