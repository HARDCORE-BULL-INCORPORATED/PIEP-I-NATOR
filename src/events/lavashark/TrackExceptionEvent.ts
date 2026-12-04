import { BaseLavaSharkEvent } from './base/BaseLavaSharkEvent.js';
import { embeds } from '../../embeds/index.js';
import { parseSoundyUnplayable } from '../../utils/functions/soundy.js';

import type { Client } from 'discord.js';
import type { Player, Track } from 'lavashark';
import type { LoadException } from 'lavashark/typings/src/@types/REST.types.js';
import type { Bot } from '../../@types/index.js';


/**
 * TrackException event handler
 * Reports tracks Lavalink could not play instead of silently skipping them
 */
export class TrackExceptionEvent extends BaseLavaSharkEvent<'trackException'> {
    public getEventName(): 'trackException' {
        return 'trackException';
    }

    public async execute(
        bot: Bot,
        client: Client,
        player: Player,
        track: Track,
        exception: LoadException & { cause: string }
    ): Promise<void> {
        const reason = parseSoundyUnplayable(exception)?.code ?? exception.message;
        bot.logger.error(
            bot.shardId,
            `[TrackException] ${track.title} (${track.uri}): ${exception.message} (${exception.cause})`
        );

        try {
            const cachedChannel = player.textChannelId
                ? client.channels.cache.get(player.textChannelId)
                : null;
            const channel = player.metadata?.channel ?? cachedChannel;

            if (!channel?.isSendable()) return;

            const lng = bot.guildLanguageManager?.get(player.guildId);
            await channel.send({
                embeds: [embeds.textWarningMsg(bot, bot.i18n.t('events:MESSAGE_TRACK_EXCEPTION', {
                    title: track.title,
                    reason,
                    lng
                }))]
            });
        } catch (error) {
            bot.logger.error(bot.shardId, `[TrackException] Failed to notify the channel: ${error}`);
        }
    }
}
