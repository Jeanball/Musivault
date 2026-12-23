const DEV_DEFAULT_ORIGINS = ['http://localhost:5173', 'http://localhost:3000'];

/**
 * The origins the API accepts, from `CORS_ORIGINS` and `NODE_ENV`: `true` for any,
 * otherwise an explicit list. `CORS_ORIGINS=*` means any; in development without it,
 * it is the Vite and Docker dev ports on localhost. In production without it, it is
 * an empty list: the standard deployment (the shipped frontend's nginx proxies `/api`
 * to the backend) is same-origin, which `isSameOriginRequest` accepts whatever this
 * returns; only a deployment that puts the frontend and the API on genuinely different
 * origins, with nothing unifying them, needs to set `CORS_ORIGINS` explicitly.
 */
export function getCorsOrigins(env: NodeJS.ProcessEnv = process.env): string[] | true {
    if (env.CORS_ORIGINS === '*') {
        return true;
    }
    if (env.CORS_ORIGINS) {
        return env.CORS_ORIGINS.split(',').map(o => o.trim());
    }
    if (env.NODE_ENV === 'production') {
        return [];
    }
    return DEV_DEFAULT_ORIGINS;
}

/**
 * Whether development, with no explicit `CORS_ORIGINS`, also accepts loopback and
 * private-network origins. Vite's `--host` prints a LAN URL and Vite moves to the
 * next port when 5173 is taken, so a fixed list rejects both. An explicit
 * `CORS_ORIGINS` and production keep exactly what they list.
 */
export function allowsLocalNetworkOrigins(env: NodeJS.ProcessEnv = process.env): boolean {
    return env.NODE_ENV !== 'production' && !env.CORS_ORIGINS;
}

/**
 * True for an http(s) origin whose host is loopback (`localhost`, `127.0.0.0/8`,
 * `[::1]`, `0.0.0.0`) or a private IPv4 address (10/8, 172.16/12, 192.168/16),
 * on any port. Anything else, including public hosts that merely look similar
 * (`localhost.example.com`, `192.168.1.1.example.com`), is false.
 */
export function isLocalNetworkOrigin(origin: string): boolean {
    let url: URL;
    try {
        url = new URL(origin);
    } catch {
        return false;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        return false;
    }

    const host = url.hostname;
    if (host === 'localhost' || host === '[::1]' || host === '0.0.0.0') {
        return true;
    }

    const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
    if (!match) {
        return false;
    }
    const [a, b, c, d] = match.slice(1).map(Number);
    if ([a, b, c, d].some(part => part > 255)) {
        return false;
    }
    return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

/**
 * True when `origin` (the `Origin` header) names the host the request was sent to (the `Host`
 * header, which the shipped nginx passes through as the client sent it, port included: `$host` would drop
 * the port and refuse every login on a port other than 80 or 443). Browsers send `Origin` on same-origin POSTs
 * too, so a request without `CORS_ORIGINS` set would otherwise be refused at login. A page on
 * another site can't send a matching pair: it can't forge `Origin`, and `Host` is the target's.
 * The scheme is not compared: behind a TLS-terminating proxy in front of nginx the backend sees
 * `http` while the browser's origin is `https`, and both schemes are the same host.
 */
export function isSameOriginRequest(origin: string, host: string | undefined): boolean {
    if (!host) return false;
    try {
        return new URL(origin).host.toLowerCase() === host.toLowerCase();
    } catch {
        return false;
    }
}
