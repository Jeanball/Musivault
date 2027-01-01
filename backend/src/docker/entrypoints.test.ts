// A container entrypoint, run with `sh` in a sandbox: its fixed paths are moved into a temporary
// folder and the programs it calls are stubs, so neither Docker nor root is needed.
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const repo = path.resolve(__dirname, '../../..');
let box: string;

beforeEach(() => {
    box = mkdtempSync(path.join(tmpdir(), 'entrypoint-'));
    for (const dir of ['bin', 'etc', 'tmp', 'app']) mkdirSync(path.join(box, dir));
    stub('id', 'echo "$FAKE_ID"');
    // Each of these only records how it was called
    for (const name of ['chown', 'su-exec']) stub(name, `echo "${name} $*" >> "${box}/calls"`);
});

afterEach(() => {
    spawnSync('chmod', ['-R', 'u+w', box]);
    rmSync(box, { recursive: true, force: true });
});

function stub(name: string, body: string) {
    writeFileSync(path.join(box, 'bin', name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
}

/** Runs an entrypoint of the repository as user `uid`, with `args` as the image's command. */
function run(script: string, uid: number, args: string[] = []) {
    const moved: Record<string, string> = { '/app': `${box}/app`, '/etc/nginx': `${box}/etc`, '/tmp': `${box}/tmp` };
    const source = readFileSync(path.join(repo, script), 'utf8').replace(/\/etc\/nginx|\/app\b|\/tmp(?=\/)/g, m => moved[m]);
    const copy = path.join(box, 'entrypoint.sh');
    writeFileSync(copy, source);
    return spawnSync('sh', [copy, ...args], {
        encoding: 'utf8',
        env: { PATH: `${box}/bin:${process.env.PATH}`, FAKE_ID: String(uid) },
    });
}

const calls = () => (existsSync(`${box}/calls`) ? readFileSync(`${box}/calls`, 'utf8') : '');

describe('backend entrypoint', () => {
    const script = 'backend/docker-entrypoint.sh';
    const command = ['sh', '-c', 'echo started'];

    it('as root, gives the folders to nodejs and runs the command through su-exec', () => {
        const result = run(script, 0, command);

        expect(result.status).toBe(0);
        expect(calls()).toContain(`chown -R nodejs:nodejs ${box}/app/logs`);
        expect(calls()).toContain(`chown -R nodejs:nodejs ${box}/app/uploads`);
        expect(calls()).toContain('su-exec nodejs sh -c echo started');
    });

    it('as another user, creates the folders and runs the command itself', () => {
        const result = run(script, 12345, command);

        expect(result.status).toBe(0);
        expect(result.stdout).toBe('started\n');
        expect(calls()).toBe('');
        expect(existsSync(`${box}/app/logs/imports`)).toBe(true);
        expect(existsSync(`${box}/app/uploads/covers`)).toBe(true);
    });

    // Root writes anywhere, so the folder permissions mean nothing when the tests run as root
    it.skipIf(process.getuid?.() === 0)('as another user, stops and names a folder it cannot write', () => {
        mkdirSync(`${box}/app/uploads`);
        chmodSync(`${box}/app/uploads`, 0o555);

        const result = run(script, 12345, command);

        expect(result.status).toBe(1);
        expect(result.stdout).toBe('');
        expect(result.stderr).toContain(`${box}/app/uploads is not writable by user 12345:12345`);
        expect(result.stderr).toContain('chown -R 12345:12345');
    });
});
