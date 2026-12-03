import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../auth/guard';
import {
    getAggregatedStatsForPeriod,
    getAvailableYears,
    getMonthlyBreakdown,
    getSessionStats,
    getTimeline,
    TIMELINE_STATS,
    type TimelineStat,
} from './service';
import { isValidPeriod, periodToRange, type Period } from '@gandhi/core/utils/period';

// Discord snowflakes are numeric ids; constrain params/queries so malformed input
// is rejected with 400 by Fastify's validation before any handler runs.
const guildIdPattern = '^[0-9]{5,25}$';

// Optional calendar period (UTC). month requires year.
const periodProps = {
    year: { type: 'integer', minimum: 2000, maximum: 9999 },
    month: { type: 'integer', minimum: 1, maximum: 12 },
} as const;
type PeriodQuery = { year?: number; month?: number };

function toPeriod(q: PeriodQuery): Period | null {
    const p: Period = { year: q.year, month: q.month };
    return isValidPeriod(p) ? p : null;
}

export async function registerStatsRoutes(app: FastifyInstance): Promise<void> {
    // Aggregate stats across every server the user has data on.
    app.get<{ Querystring: PeriodQuery }>(
        '/api/stats/global',
        { preHandler: requireAuth, schema: { querystring: { type: 'object', properties: periodProps } } },
        async (request, reply) => {
            const session = request.authSession!;
            const period = toPeriod(request.query);
            if (!period) return reply.code(400).send({ error: 'invalid_period' });
            return { scope: 'global', period, stats: await getAggregatedStatsForPeriod(session.userId, period) };
        },
    );

    // Years with history, for period pickers. guildId scopes to one server.
    app.get<{ Querystring: { guildId?: string } }>(
        '/api/stats/years',
        {
            preHandler: requireAuth,
            schema: {
                querystring: { type: 'object', properties: { guildId: { type: 'string', pattern: guildIdPattern } } },
            },
        },
        async (request) => {
            const session = request.authSession!;
            return { years: await getAvailableYears(session.userId, request.query.guildId) };
        },
    );

    // 12 monthly totals (every time_* stat) of a given year. guildId scopes to one server.
    app.get<{ Querystring: { guildId?: string; year: number } }>(
        '/api/stats/monthly',
        {
            preHandler: requireAuth,
            schema: {
                querystring: {
                    type: 'object',
                    required: ['year'],
                    properties: { guildId: { type: 'string', pattern: guildIdPattern }, year: periodProps.year },
                },
            },
        },
        async (request) => {
            const session = request.authSession!;
            const { guildId, year } = request.query;
            return { year, guildId: guildId ?? null, months: await getMonthlyBreakdown(session.userId, year, guildId) };
        },
    );

    // The user's current voice session (live), if any.
    app.get('/api/stats/session', { preHandler: requireAuth }, async (request) => {
        const session = request.authSession!;
        const result = await getSessionStats(session.userId);
        return { scope: 'session', ...result };
    });

    // Aggregate stats for a single server. Only ever returns the caller's own data.
    app.get<{ Params: { guildId: string }; Querystring: PeriodQuery }>(
        '/api/stats/guild/:guildId',
        {
            preHandler: requireAuth,
            schema: {
                params: {
                    type: 'object',
                    required: ['guildId'],
                    properties: { guildId: { type: 'string', pattern: guildIdPattern } },
                },
                querystring: { type: 'object', properties: periodProps },
            },
        },
        async (request, reply) => {
            const session = request.authSession!;
            const { guildId } = request.params;
            const period = toPeriod(request.query);
            if (!period) return reply.code(400).send({ error: 'invalid_period' });
            return { scope: 'guild', guildId, period, stats: await getAggregatedStatsForPeriod(session.userId, period, guildId) };
        },
    );

    // Daily timeline for the heatmap. scope defaults to global; pass guildId to
    // scope to a single server. stat defaults to time_connected.
    app.get<{ Querystring: { guildId?: string; stat?: TimelineStat; from?: number; to?: number; year?: number } }>(
        '/api/timeline',
        {
            preHandler: requireAuth,
            schema: {
                querystring: {
                    type: 'object',
                    properties: {
                        guildId: { type: 'string', pattern: guildIdPattern },
                        stat: { type: 'string', enum: [...TIMELINE_STATS] },
                        from: { type: 'integer', minimum: 0 },
                        to: { type: 'integer', minimum: 0 },
                        // Shortcut for from/to covering a whole UTC year.
                        year: periodProps.year,
                    },
                },
            },
        },
        async (request) => {
            const session = request.authSession!;
            const { guildId, stat, year } = request.query;
            const range = year !== undefined ? periodToRange({ year }) : request.query;
            const { from, to } = range;
            const points = await getTimeline(session.userId, stat ?? 'time_connected', guildId, from, to);
            return { scope: guildId ? 'guild' : 'global', guildId: guildId ?? null, stat: stat ?? 'time_connected', points };
        },
    );
}
