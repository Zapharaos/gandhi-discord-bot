import {Command, CommandDeferType} from "@commands/commands";
import {APIEmbedField, ChatInputCommandInteraction, EmbedBuilder, PermissionsString} from "discord.js";
import {InteractionUser, InteractionUtils} from "@utils/interaction";
import {UserStatsController} from "@controllers/user-stats";
import {StartTimestampsController} from "@controllers/start-timestamps";
import {TimeUtils} from "@gandhi/core/utils/time";
import {
    StatKey as UserStatsKey,
    UserStatsFields,
    UserStatsModel
} from "@gandhi/core/models/database/user_stats";
import {StartTimestampsModel, StartTsFields, StatKey} from "@gandhi/core/models/database/start_timestamps";
import {getPeriodTotalsByUser, readPeriodOptions, TIME_STATS} from "@utils/period";

export class StatsCommand implements Command {
    public names = ['stats'];
    public deferType = CommandDeferType.HIDDEN;
    public requireClientPerms: PermissionsString[] = [];

    public async execute(intr: ChatInputCommandInteraction): Promise<void> {
        const guildId = InteractionUtils.getGuildId(intr);
        if (!guildId) {
            await InteractionUtils.editReply(intr, 'This command can only be used in a server.');
            return;
        }

        const interactionUser: InteractionUser = InteractionUtils.getInteractionUser(intr);
        const global = intr.options.getString('scope') === 'global';
        const periodOpts = readPeriodOptions(intr);
        if ('error' in periodOpts) {
            await InteractionUtils.editReply(intr, `❌ ${periodOpts.error}`);
            return;
        }

        // Cross-server stats are personal: only for yourself.
        if (global && interactionUser.id !== intr.user.id) {
            await InteractionUtils.editReply(intr, '❌ Stats across all servers are only available for yourself.');
            return;
        }

        // Check if target user is private and not the command user
        if (interactionUser.id !== intr.user.id) {
            const isPrivate = await UserStatsController.isUserPrivate(guildId, interactionUser.id);
            if (isPrivate) {
                await InteractionUtils.send(intr, `❌ This user has enabled private mode and cannot be targeted.`);
                return;
            }
        }

        // Get the user stats (this server, or every server summed)
        const now = Date.now();
        const rowsUserStats = global
            ? await UserStatsController.getUserData(interactionUser.id)
            : [await UserStatsController.getUserInGuild(guildId, interactionUser.id)].filter((r) => !!r);
        const rowsStartTs = global
            ? await StartTimestampsController.getUserData(interactionUser.id)
            : [await StartTimestampsController.getUserByGuild(guildId, interactionUser.id)].filter((r) => !!r);

        // User has no stats yet
        if (!rowsUserStats.length && !rowsStartTs.length) {
            await InteractionUtils.send(intr, `${InteractionUtils.getInteractionUserRaw(intr)} has no stats yet!`);
            return;
        }

        // Combine each server's stored stats with its live session, then fold.
        const startByGuild = new Map(rowsStartTs.map((r) => [r!.guild_id, StartTimestampsModel.fromStartTimestamps(r!)]));
        const guildIds = new Set<string | null>([
            ...rowsUserStats.map((r) => r!.guild_id),
            ...rowsStartTs.map((r) => r!.guild_id),
        ]);
        const stats = new UserStatsModel();
        let liveStart: StartTimestampsModel | null = null;
        for (const gid of guildIds) {
            const row = rowsUserStats.find((r) => r!.guild_id === gid);
            const model = UserStatsModel.fromUserStats(row ?? {});
            const start = startByGuild.get(gid);
            if (start?.isActive()) {
                start.combineAllWithUserStats(model, now);
                stats.isLive = true;
                liveStart = start;
            }
            this.fold(stats, model);
        }

        // Restrict durations to the requested period (records/counts stay all-time).
        if (periodOpts.from !== undefined && periodOpts.to !== undefined) {
            const totals = (await getPeriodTotalsByUser(
                { guildID: global ? undefined : guildId, userID: interactionUser.id },
                periodOpts.from,
                periodOpts.to,
                now,
            )).get(interactionUser.id);
            for (const stat of TIME_STATS) stats[stat] = totals?.[stat] ?? 0;
        }
        const startTimestamps = liveStart ?? new StartTimestampsModel();

        // Build the embed builder fields
        const fields = [
            this.buildTotalFields(stats),
            this.buildMaxFields(stats),
            this.buildCountFields(stats)
        ]
        if (stats.isLive) {
            fields.push(this.buildLiveFields(startTimestamps, now));
        }
        const titleSuffix = [periodOpts.label, global ? 'all servers' : null].filter(Boolean).join(' · ');
        const ebs = this.buildEmbedBuilders(fields, interactionUser, titleSuffix, periodOpts.label !== null);

        await InteractionUtils.replyWithPagination(intr, ebs);
    }

    private buildTotalFields(stats: UserStatsModel): APIEmbedField[] {
        return [
            {
                name: '**Total Connected**',
                value: this.formatTimeUserStat(stats, UserStatsFields.TimeConnected)
            },
            {
                name: '**Total Muted**',
                value: this.formatTimeUserStat(stats, UserStatsFields.TimeMuted)
            },
            {
                name: '**Total Deafened**',
                value: this.formatTimeUserStat(stats, UserStatsFields.TimeDeafened)
            },
            {
                name: '**Total Screen Sharing**',
                value: this.formatTimeUserStat(stats, UserStatsFields.TimeScreenSharing)
            },
            {
                name: '**Total Camera**',
                value: this.formatTimeUserStat(stats, UserStatsFields.TimeCamera)
            },
            {
                name: '**Daily Streak**',
                value: stats.formatStatAsString(UserStatsFields.DailyStreak)
            },
            {
                name: '**Last Activity**',
                value: stats.isLive ?
                    'Now' :
                    !stats.last_activity ?
                        'Never' :
                        stats.formatStatAsDate(UserStatsFields.LastActivity) ?? ''
            }
        ];
    }

    private buildMaxFields(stats: UserStatsModel): APIEmbedField[] {
        return [
            {
                name: '**Max Connected**',
                value: this.formatTimeUserStat(stats, UserStatsFields.MaxConnected)
            },
            {
                name: '**Max Muted**',
                value: this.formatTimeUserStat(stats, UserStatsFields.MaxMuted)
            },
            {
                name: '**Max Deafened**',
                value: this.formatTimeUserStat(stats, UserStatsFields.MaxDeafened)
            },
            {
                name: '**Max Screen Sharing**',
                value: this.formatTimeUserStat(stats, UserStatsFields.MaxScreenSharing)
            },
            {
                name: '**Max Camera**',
                value: this.formatTimeUserStat(stats, UserStatsFields.MaxCamera)
            },
            {
                name: '**Max Daily Streak**',
                value: stats.formatStatAsString(UserStatsFields.MaxDailyStreak)
            }
        ]
    }

    private buildCountFields(stats: UserStatsModel): APIEmbedField[] {
        return [
            {
                name: '**Count Connected**',
                value: stats.formatStatAsString(UserStatsFields.CountConnected)
            },
            {
                name: '**Count Channel Switch**',
                value: stats.formatStatAsString(UserStatsFields.CountSwitch)
            },
            {
                name: '**Count Muted**',
                value: stats.formatStatAsString(UserStatsFields.CountMuted)
            },
            {
                name: '**Count Deafened**',
                value: stats.formatStatAsString(UserStatsFields.CountDeafened)
            },
            {
                name: '**Count Screen Sharing**',
                value: stats.formatStatAsString(UserStatsFields.CountScreenSharing)
            },
            {
                name: '**Count Camera**',
                value: stats.formatStatAsString(UserStatsFields.CountCamera)
            }
        ]
    }

    private buildLiveFields(stats: StartTimestampsModel, now: number): APIEmbedField[] {
        const fields: APIEmbedField[] = [];

        const connected = this.formatTimeStartStat(stats, StartTsFields.StartConnected, now);
        if (connected) {
            fields.push({
                name: '**Live Connected**',
                value: connected
            });
        }

        const muted = this.formatTimeStartStat(stats, StartTsFields.StartMuted, now);
        if (muted) {
            fields.push({
                name: '**Live Muted**',
                value: muted
            });
        }

        const deafened = this.formatTimeStartStat(stats, StartTsFields.StartDeafened, now);
        if (deafened) {
            fields.push({
                name: '**Live Deafened**',
                value: deafened
            });
        }

        const screenSharing = this.formatTimeStartStat(stats, StartTsFields.StartScreenSharing, now);
        if (screenSharing) {
            fields.push({
                name: '**Live Screen Sharing**',
                value: screenSharing
            });
        }

        const camera = this.formatTimeStartStat(stats, StartTsFields.StartCamera, now);
        if (camera) {
            fields.push({
                name: '**Live Camera**',
                value: camera
            });
        }

        return fields;
    }

    /** Sums durations and counts; keeps the highest record / streak / last activity. */
    private fold(acc: UserStatsModel, m: UserStatsModel): void {
        for (const k of TIME_STATS) acc[k] += m[k];
        acc.count_connected += m.count_connected;
        acc.count_switch += m.count_switch;
        acc.count_muted += m.count_muted;
        acc.count_deafened += m.count_deafened;
        acc.count_screen_sharing += m.count_screen_sharing;
        acc.count_camera += m.count_camera;
        acc.max_connected = Math.max(acc.max_connected, m.max_connected);
        acc.max_muted = Math.max(acc.max_muted, m.max_muted);
        acc.max_deafened = Math.max(acc.max_deafened, m.max_deafened);
        acc.max_screen_sharing = Math.max(acc.max_screen_sharing, m.max_screen_sharing);
        acc.max_camera = Math.max(acc.max_camera, m.max_camera);
        acc.max_daily_streak = Math.max(acc.max_daily_streak, m.max_daily_streak);
        acc.daily_streak = Math.max(acc.daily_streak, m.daily_streak);
        acc.last_activity = Math.max(acc.last_activity, m.last_activity);
    }

    private buildEmbedBuilders(items: APIEmbedField[][], user: InteractionUser, titleSuffix = '', hasPeriod = false): EmbedBuilder[] {
        const ebs: EmbedBuilder[] = [];

        items.forEach((fields, index) => {
            const eb = new EmbedBuilder()
                .setTitle(`Statistics for ${user.name}${titleSuffix ? ` — ${titleSuffix}` : ''}`)
                .setFields(fields)
                .setFooter({
                    text: user.name,
                    iconURL: user.avatar
                })
                .setTimestamp()
            // Page 0 holds the period durations; records/counts pages are all-time.
            if (hasPeriod && (index === 1 || index === 2)) {
                eb.setDescription('_All-time values (not restricted to the period)._');
            }
            ebs.push(eb);
        });

        return ebs;
    }

    private formatTimeUserStat(stats: UserStatsModel, key : UserStatsKey): string {
        let value = stats.formatStatAsDuration(key)
        if (!value) return '';
        const percentage = stats.formatStatAsPercentage(key);
        if (percentage) {
            value += `\n${percentage}`;
        }
        return value;
    }

    private formatTimeStartStat(stats: StartTimestampsModel, key : StatKey, now: number): string | null{
        const value = stats[key];
        if (!value) return null;

        const date = TimeUtils.formatDate(new Date(value));
        const duration = TimeUtils.getDuration(value, now);

        return `${date}\n${TimeUtils.formatDuration(duration)}`;
    }
}
