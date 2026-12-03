import type { FastifyInstance } from 'fastify';
import { requireAuth } from '../auth/guard';
import { resolveUserGuilds } from '../me/guilds';
import { getGlobalUserWrapped, getGuildWrapped, getUserWrapped } from './service';

const guildIdPattern = '^[0-9]{5,25}$';
const schema = {
    params: {
        type: 'object',
        required: ['guildId'],
        properties: { guildId: { type: 'string', pattern: guildIdPattern } },
    },
    querystring: {
        type: 'object',
        properties: { year: { type: 'integer', minimum: 2000, maximum: 9999 } },
    },
} as const;

type Req = { Params: { guildId: string }; Querystring: { year?: number } };

export async function registerWrappedRoutes(app: FastifyInstance): Promise<void> {
    // The signed-in user's recap across every server they share with the bot.
    app.get<{ Querystring: { year?: number } }>(
        '/api/wrapped/me',
        { preHandler: requireAuth, schema: { querystring: schema.querystring } },
        async (request) => {
            const session = request.authSession!;
            const year = request.query.year ?? new Date().getUTCFullYear();
            return getGlobalUserWrapped(session.userId, year, await resolveUserGuilds(session));
        },
    );

    // The signed-in member's yearly recap on one server.
    app.get<Req>('/api/wrapped/:guildId/me', { preHandler: requireAuth, schema }, async (request, reply) => {
        const session = request.authSession!;
        const { guildId } = request.params;
        const allowed = new Set((await resolveUserGuilds(session)).map((g) => g.id));
        if (!allowed.has(guildId)) return reply.code(403).send({ error: 'forbidden' });
        const year = request.query.year ?? new Date().getUTCFullYear();
        return getUserWrapped(guildId, session.userId, year, allowed);
    });

    // The server's yearly recap (private members counted in totals, never named).
    app.get<Req>('/api/wrapped/:guildId', { preHandler: requireAuth, schema }, async (request, reply) => {
        const session = request.authSession!;
        const { guildId } = request.params;
        const allowed = new Set((await resolveUserGuilds(session)).map((g) => g.id));
        if (!allowed.has(guildId)) return reply.code(403).send({ error: 'forbidden' });
        const year = request.query.year ?? new Date().getUTCFullYear();
        return getGuildWrapped(guildId, year);
    });
}
