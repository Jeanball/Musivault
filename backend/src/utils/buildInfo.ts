import { execFile } from 'child_process';

export interface BuildInfo {
  /** Full commit SHA, or null when it is not known. */
  commitSha: string | null;
  /** Commit date as ISO 8601 in UTC, or null when it is not known. */
  commitDate: string | null;
  /** True when the local working tree has uncommitted or untracked files. */
  dirty: boolean;
}

export type GitRunner = (args: string[]) => Promise<string>;

// What the Dockerfiles and earlier code use when no commit is passed in.
const NO_COMMIT = ['', 'unknown', 'dev'];

const runGitHere: GitRunner = (args) =>
  new Promise((resolve, reject) => {
    execFile('git', args, { cwd: __dirname, timeout: 2000 }, (error, stdout) =>
      error ? reject(error) : resolve(stdout)
    );
  });

const toIsoDate = (value: string | undefined): string | null => {
  const date = new Date(value ?? '');
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

/**
 * Build a reader for the commit the backend runs from. `COMMIT_SHA` and
 * `BUILD_DATE` (a commit date, despite its name) win. Outside production,
 * with no commit given, it runs Git and caches the answer for `ttlMs`, so a new
 * commit or branch shows without a restart and the public version route cannot
 * start a Git process on every request. The reader never rejects: whatever it
 * cannot find out is null.
 */
export function createBuildInfoReader({
  env = process.env,
  runGit = runGitHere,
  now = Date.now,
  ttlMs = 5000,
}: {
  env?: NodeJS.ProcessEnv;
  runGit?: GitRunner;
  now?: () => number;
  ttlMs?: number;
} = {}): () => Promise<BuildInfo> {
  let cached: { at: number; info: Promise<BuildInfo> } | undefined;

  const readGit = async (envDate: string | null): Promise<BuildInfo> => {
    try {
      const [commit, status] = await Promise.all([
        runGit(['log', '-1', '--format=%H%n%cI']),
        // --no-optional-locks: a status check must not block the developer's own Git commands.
        runGit(['--no-optional-locks', 'status', '--porcelain']),
      ]);
      const [sha, date] = commit.trim().split('\n');
      return { commitSha: sha || null, commitDate: envDate ?? toIsoDate(date), dirty: status.trim() !== '' };
    } catch {
      return { commitSha: null, commitDate: envDate, dirty: false };
    }
  };

  return () => {
    const sha = env.COMMIT_SHA ?? '';
    const commitSha = NO_COMMIT.includes(sha) ? null : sha;
    const commitDate = toIsoDate(env.BUILD_DATE);

    if (commitSha || env.NODE_ENV === 'production') {
      return Promise.resolve({ commitSha, commitDate, dirty: false });
    }

    if (!cached || now() - cached.at >= ttlMs) {
      cached = { at: now(), info: readGit(commitDate) };
    }
    return cached.info;
  };
}
