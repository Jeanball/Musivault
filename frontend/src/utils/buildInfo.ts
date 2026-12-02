import type { VersionInfo } from '../types/system.types';

// A version number as the channel means someone pinned the image tag of a release.
const RELEASE_TAG = /^v?\d+\.\d+(\.\d+)?$/;

/**
 * Whether this is a released build: the channel is `latest`, `stable`, a release
 * number or not set, and the app version has no pre-release suffix.
 */
export function isStableBuild({ version, channel = '' }: VersionInfo): boolean {
    const releaseChannel = ['', 'latest', 'stable'].includes(channel) || RELEASE_TAG.test(channel);
    return releaseChannel && !version.includes('-');
}

/** The short commit, marked `+changes` for a modified working tree, or null if unknown. */
export function commitLabel({ commitSha, dirty }: VersionInfo): string | null {
    return commitSha ? `${commitSha.substring(0, 7)}${dirty ? '+changes' : ''}` : null;
}

const utcDay = (value: string | null | undefined): string | null => {
    const date = new Date(value ?? '');
    return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
};

/** The footer text that tells pre-release builds apart, or null for a stable build. */
export function buildLabel(info: VersionInfo): string | null {
    if (isStableBuild(info)) return null;
    return [info.channel, commitLabel(info), utcDay(info.commitDate)].filter(Boolean).join(' · ') || null;
}
