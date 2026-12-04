import { LoadType } from '../../@types/index.js';

import type { Client } from 'discord.js';


/**
 * Fields Soundy adds to the message of an unplayable SoundCloud track.
 * `duration` is in milliseconds.
 */
export interface SoundyUnplayableInfo {
    readonly code: string;
    readonly id?: number;
    readonly title?: string;
    readonly author?: string;
    readonly duration?: number;
    readonly uri?: string;
}

/** Result of a search that may have been retried on YouTube. */
export interface SoundCloudSearchResult {
    /** Lavalink load result to pass to the play commands. */
    readonly result: any;
    /** Soundy's unplayable payload when the original URL was rejected. */
    readonly unplayable: SoundyUnplayableInfo | null;
    /** Whether `result` is a YouTube search instead of the original SoundCloud error. */
    readonly usedFallback: boolean;
}

const SOUNDCLOUD_HOSTS = new Set([
    'soundcloud.com',
    'www.soundcloud.com',
    'm.soundcloud.com',
    'on.soundcloud.com',
]);

/**
 * Soundy appends a one-line JSON object to its exception messages:
 * `soundy={"code":"SOUNDCLOUD_DRM",...}`.
 */
const SOUNDY_PAYLOAD_PATTERN = /soundy=(\{[^\r\n]*\})/;


/**
 * Check whether a query is a SoundCloud URL that Soundy handles.
 * @param value Query entered by the user.
 * @returns True for soundcloud.com and on.soundcloud.com links.
 */
export function isSoundCloudUrl(value: string): boolean {
    try {
        const url = new URL(value.trim());
        return (url.protocol === 'http:' || url.protocol === 'https:')
            && SOUNDCLOUD_HOSTS.has(url.hostname.toLowerCase());
    } catch {
        return false;
    }
}

/**
 * Read Soundy's unplayable payload from a Lavalink error response.
 * Lavalink keeps the original exception in `causeStackTrace`; other clients
 * expose it as `cause` or `message`, so all of them are checked.
 * @param data `data` field of a Lavalink `error` load result.
 * @returns Parsed payload, or null when the error is not a Soundy rejection.
 */
export function parseSoundyUnplayable(data: unknown): SoundyUnplayableInfo | null {
    if (!data || typeof data !== 'object') return null;

    const record = data as Record<string, unknown>;
    const texts: unknown[] = [
        record.causeStackTrace,
        record.cause,
        record.message,
        record.stackTrace,
    ];

    const exception = record.exception;
    if (exception && typeof exception === 'object') {
        const exceptionRecord = exception as Record<string, unknown>;
        texts.push(exceptionRecord.cause, exceptionRecord.message, exceptionRecord.stackTrace);
    }

    for (const text of texts) {
        if (typeof text !== 'string') continue;
        const match = SOUNDY_PAYLOAD_PATTERN.exec(text);
        if (!match) continue;
        const info = parsePayload(match[1]);
        if (info) return info;
    }

    return null;
}

/**
 * Search Lavalink and retry a rejected SoundCloud URL on YouTube.
 * SoundCloud serves many popular tracks only as FairPlay-encrypted HLS, which
 * no server-side player can decode. Soundy reports these tracks at load time
 * with a machine-readable code; the title and author are used to find a
 * playable version on YouTube.
 * @param client Discord client with an attached LavaShark instance.
 * @param query Search query or URL entered by the user.
 * @returns Original result, or the YouTube search when a fallback was found.
 */
export async function searchWithSoundCloudFallback(client: Client, query: string): Promise<SoundCloudSearchResult> {
    const result = await client.lavashark.search(query);

    if (result.loadType !== LoadType.ERROR || !isSoundCloudUrl(query)) {
        return { result, unplayable: null, usedFallback: false };
    }

    const unplayable = parseSoundyUnplayable((result as any).data);
    const title = unplayable?.title?.trim();
    if (!unplayable || !title) {
        return { result, unplayable, usedFallback: false };
    }

    const author = unplayable.author?.trim();
    const fallbackQuery = author ? `${author} - ${title}` : title;

    try {
        const fallback = await client.lavashark.search(fallbackQuery, 'youtube');
        if (fallback.loadType === LoadType.ERROR || fallback.loadType === LoadType.EMPTY || fallback.tracks.length === 0) {
            return { result, unplayable, usedFallback: false };
        }
        return { result: fallback, unplayable, usedFallback: true };
    } catch {
        return { result, unplayable, usedFallback: false };
    }
}

function parsePayload(json: string): SoundyUnplayableInfo | null {
    try {
        const payload = JSON.parse(json) as Record<string, unknown>;
        if (typeof payload.code !== 'string') return null;

        return {
            code: payload.code,
            id: typeof payload.id === 'number' ? payload.id : undefined,
            title: typeof payload.title === 'string' ? payload.title : undefined,
            author: typeof payload.author === 'string' ? payload.author : undefined,
            duration: typeof payload.duration === 'number' ? payload.duration : undefined,
            uri: typeof payload.uri === 'string' ? payload.uri : undefined,
        };
    } catch {
        return null;
    }
}
