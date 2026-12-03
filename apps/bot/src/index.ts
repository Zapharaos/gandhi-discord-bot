import {Client, GatewayIntentBits, REST, Partials} from 'discord.js';
import dotenv from 'dotenv';
import * as process from "node:process";

import {Bot} from "@models/bot";
import {Logger} from "@services/logger";
import {Command} from "@commands/commands";
import {CommandHandler} from "@events/command-handler";
import {PingCommand} from "@commands/utility/ping";
import {CommandMetadata} from "@commands/metadata";
import {CommandRegistrationService} from "@services/command-registration-service";
import {EventDataService} from "@services/event-data-service";
import Logs from '../lang/logs.json';
import {ServerSettingsCommand} from "@commands/utility/server-settings";
import {UserSettingsCommand} from "@commands/utility/user-settings";
import {MyServersCommand} from "@commands/utility/my-servers";
import {ResetStatsCommand} from "@commands/utility/reset-stats";
import {DeleteDataCommand} from "@commands/utility/delete-data";
import {ExportDataCommand} from "@commands/utility/export-data";
import {ClashCommand} from "@commands/fun/clash";
import {BiggusdickusCommand} from "@commands/stats/biggusdickus";
import {RankCommand} from "@commands/stats/rank";
import {StatsCommand} from "@commands/stats/stats";
import {HeatmapCommand} from "@commands/stats/heatmap";
import {WrappedCommand} from "@commands/stats/wrapped";
import {VoiceHandler} from "@events/voice-handler";
import {Voice} from "./voice/voice";
import {MovementsVoice} from "./voice/movements";
import {MuteVoice} from "./voice/mute";
import {DeafenVoice} from "./voice/deafen";
import {ScreenSharingVoice} from "./voice/screen-sharing";
import {CameraVoice} from "./voice/camera";
import {ListInactivesCommand} from "@commands/utility/list-inactives";
import {TaketimeCommand} from "@commands/fun/taketime";
import {webEvents} from "@services/web-event-publisher";
import {botHealth} from "@services/bot-health";
import {healthMetrics} from "@services/health-metrics";
import {BotEventsController} from "@controllers/bot-events";

dotenv.config();

async function start(): Promise<void> {

    Logger.info(Logs.info.appStarted);

    // Deploy commands
    try {
        const rest = new REST({version: '10'}).setToken(process.env.DISCORD_TOKEN ?? "");
        const commandRegistrationService = new CommandRegistrationService(rest);
        const localCmds = [
            ...Object.values(CommandMetadata).sort((a, b) => (a.name > b.name ? 1 : -1)),
        ];
        await commandRegistrationService.process(localCmds, process.argv);
        // Skip the rest of the script if we're just deploying commands
        if(process.argv[2] === 'commands') return;
    } catch (error) {
        await Logger.error(Logs.error.commandAction, error);
    }

    // Wait for any final logs to be written.
    await new Promise(resolve => setTimeout(resolve, 1000));

    // Services
    const eventDataService = new EventDataService();

    // Record the boot early so crash inference (startup without a preceding
    // shutdown) also covers boots that never reach ready.
    void BotEventsController.record('startup');
    healthMetrics.start();

    // Optional live-event bridge to the web service (no-op if not configured).
    webEvents.start();

    // Client
    const client = new Client({
        intents: [
            GatewayIntentBits.Guilds,
            GatewayIntentBits.GuildVoiceStates,
            GatewayIntentBits.GuildMembers,
            GatewayIntentBits.GuildMessages,
            GatewayIntentBits.GuildMessageReactions,
            GatewayIntentBits.MessageContent,
            GatewayIntentBits.DirectMessages,
            GatewayIntentBits.DirectMessageReactions,
        ],
        partials: [
            Partials.Message,
            Partials.Channel,
            Partials.Reaction,
            Partials.User,
        ],
    });

    // Commands
    const commands: Command[] = [
        new PingCommand(),
        new ServerSettingsCommand(),
        new UserSettingsCommand(),
        new MyServersCommand(),
        new ResetStatsCommand(),
        new DeleteDataCommand(),
        new ExportDataCommand(),
        new ClashCommand(),
        new BiggusdickusCommand(),
        new RankCommand(),
        new StatsCommand(),
        new HeatmapCommand(),
        new WrappedCommand(),
        new ListInactivesCommand(),
        new TaketimeCommand(),
    ];

    // Event handlers
    const commandHandler = new CommandHandler(commands, eventDataService);

    // Voice events
    const voices: Voice[] = [
        new MovementsVoice(),
        new MuteVoice(),
        new DeafenVoice(),
        new ScreenSharingVoice(),
        new CameraVoice(),
    ];

    // Voice handlers
    const voiceHandler = new VoiceHandler(voices, eventDataService);

    // Bot
    const bot = new Bot(
        process.env.DISCORD_TOKEN ?? "",
        client,
        commandHandler,
        voiceHandler
    );

    await bot.start();

    // Heartbeat (DB) + HTTP /health server for liveness monitoring.
    botHealth.start(client);
}

start().catch(error => {
    Logger.error(Logs.error.unspecified, error);
});