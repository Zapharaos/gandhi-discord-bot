import {Command, CommandDeferType} from "@commands/commands";
import {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChatInputCommandInteraction,
    PermissionsString,
} from "discord.js";
import {InteractionUtils} from "@utils/interaction";
import {DailyStatsController} from "@controllers/daily-stats";
import {UserStatsController} from "@controllers/user-stats";
import {computeGlobalUserWrapped, computeGuildWrapped, computeUserWrapped, type WrappedDayRow} from "@gandhi/core/services/wrapped";
import {periodToRange} from "@gandhi/core/utils/period";
import {guildWrappedHtml, renderCard, userWrappedHtml} from "@models/wrapped-card";
import {Logger} from "@services/logger";

export class WrappedCommand implements Command {
    public names = ['wrapped'];
    public deferType = CommandDeferType.PUBLIC;
    public requireClientPerms: PermissionsString[] = [];

    public async execute(intr: ChatInputCommandInteraction): Promise<void> {
        const guildId = InteractionUtils.getGuildId(intr);
        if (!guildId || !intr.guild) {
            await InteractionUtils.editReply(intr, 'This command can only be used in a server.');
            return;
        }

        const scope = intr.options.getString('scope') ?? 'me';
        const year = intr.options.getInteger('year') ?? new Date().getUTCFullYear();

        // Current + previous year, for the year-over-year comparison.
        const from = periodToRange({year: year - 1}).from!;
        const to = periodToRange({year}).to!;
        const [rows, listable] = await Promise.all([
            DailyStatsController.getGuildRowsInRange(guildId, from, to),
            UserStatsController.getListableUserIds(guildId),
        ]);
        const dayRows = rows as unknown as WrappedDayRow[];

        let html: string;
        if (scope === 'global') {
            const own = (await DailyStatsController.getUserData(intr.user.id)) as unknown as WrappedDayRow[];
            const w = computeGlobalUserWrapped(intr.user.id, own.filter(r => r.day_timestamp >= from && r.day_timestamp <= to), year);
            if (w.totalConnected <= 0) {
                await InteractionUtils.editReply(intr, `You have no voice activity recorded in ${year}.`);
                return;
            }
            html = userWrappedHtml(
                w,
                intr.user.displayName,
                intr.user.displayAvatarURL({extension: 'png', size: 256}),
                `All servers (${w.servers?.length ?? 0})`,
            );
        } else if (scope === 'server') {
            const w = computeGuildWrapped(dayRows, year, listable);
            if (w.totalConnected <= 0) {
                await InteractionUtils.editReply(intr, `No voice activity recorded on this server in ${year}.`);
                return;
            }
            const ids = [...new Set([...w.top.map(m => m.userId), ...Object.values(w.champions).map(m => m!.userId)])];
            const members = await intr.guild.members.fetch({user: ids}).catch(() => null);
            const names = new Map<string, string>();
            for (const id of ids) names.set(id, members?.get(id)?.displayName ?? 'Unknown');
            html = guildWrappedHtml(w, names, intr.guild.name, intr.guild.iconURL({extension: 'png', size: 256}));
        } else {
            const w = computeUserWrapped(intr.user.id, dayRows, year, listable);
            if (w.totalConnected <= 0) {
                await InteractionUtils.editReply(intr, `You have no voice activity recorded here in ${year}.`);
                return;
            }
            const member = await intr.guild.members.fetch(intr.user.id).catch(() => null);
            html = userWrappedHtml(
                w,
                member?.displayName ?? intr.user.displayName,
                intr.user.displayAvatarURL({extension: 'png', size: 256}),
                intr.guild.name,
            );
        }

        try {
            const png = await renderCard(html);
            const file = new AttachmentBuilder(png, {name: `wrapped-${year}.png`});
            const webUrl = process.env.WEB_BASE_URL;
            const components = webUrl
                ? [new ActionRowBuilder<ButtonBuilder>().addComponents(
                    new ButtonBuilder()
                        .setStyle(ButtonStyle.Link)
                        .setLabel('See the full Wrapped')
                        .setURL(`${webUrl.replace(/\/$/, '')}/wrapped${scope === 'global' ? '' : `/${guildId}`}${scope === 'server' ? '/server' : ''}?year=${year}`),
                )]
                : [];
            await InteractionUtils.editReply(intr, {files: [file], components});
        } catch (err) {
            await Logger.error('Failed to render wrapped card', err);
            await InteractionUtils.editReply(intr, '❌ Could not generate your Wrapped, please try again later.');
        }
    }
}
