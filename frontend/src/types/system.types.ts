export interface VersionInfo {
    version: string;
    channel?: string;
    commitSha: string | null;
    /** ISO 8601, UTC. */
    commitDate: string | null;
    dirty: boolean;
    environment: string;
}
