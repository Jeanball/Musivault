// The two container entrypoints, run with `sh` in a sandbox: their fixed paths are moved into a temporary
// folder and the programs they call are stubs, so neither Docker nor root is needed.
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
    for (const name of ['chown', 'su-exec', 'nginx']) stub(name, `echo "${name} $*" >> "${box}/calls"`);
    stub('envsubst', 'sed -e "s/\\${BACKEND_HOST}/$BACKEND_HOST/g" -e "s/\\${BACKEND_PORT}/$BACKEND_PORT/g"');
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

describe('frontend entrypoint', () => {
    const script = 'frontend/docker-entrypoint.sh';
    const template = () => readFileSync(path.join(repo, 'frontend/nginx.conf.template'), 'utf8');
    const rendered = (file: string) => readFileSync(path.join(box, file), 'utf8');

    beforeEach(() => writeFileSync(`${box}/etc/nginx.conf.template`, template()));

    it('as root, writes the config to /etc/nginx and keeps the user and pid lines', () => {
        const result = run(script, 0);

        expect(result.status).toBe(0);
        const conf = rendered('etc/nginx.conf');
        expect(conf).toContain('proxy_pass http://backend:5000;');
        expect(conf).toContain('user nginx;');
        expect(conf).toContain('pid /var/run/nginx.pid;');
        expect(conf).not.toContain('client_body_temp_path');
        expect(calls()).toContain(`nginx -c ${box}/etc/nginx.conf -g daemon off;`);
    });

    it('as another user, keeps the config, pid and temporary folders in /tmp', () => {
        const result = run(script, 12345);

        expect(result.status).toBe(0);
        const conf = rendered('tmp/nginx.conf');
        expect(conf).toContain('proxy_pass http://backend:5000;');
        expect(conf).not.toMatch(/^user /m);
        expect(conf).toContain(`pid ${box}/tmp/nginx.pid;`);
        for (const kind of ['client_body', 'proxy', 'fastcgi', 'uwsgi', 'scgi']) {
            expect(conf).toMatch(new RegExp(`${kind}_temp_path ${box}/tmp/`));
        }
        expect(existsSync(`${box}/etc/nginx.conf`)).toBe(false);
        expect(calls()).toContain(`nginx -c ${box}/tmp/nginx.conf -g daemon off;`);
    });
});
