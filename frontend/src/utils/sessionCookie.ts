/**
 * Why the browser may have refused the sign-in cookie after a successful login.
 * - `insecure`: the page is on plain HTTP at an address other than localhost. The server marks the login
 *   cookie `Secure` in production, and browsers only keep a `Secure` cookie over HTTPS (or on localhost).
 * - `blocked`: anything else, such as cookies turned off for this site.
 */
export type SessionNotKeptReason = 'insecure' | 'blocked';

const LOOPBACK = /^(localhost|127(\.\d{1,3}){3}|\[::1\]|::1)$/i;

/** True for `localhost`, `*.localhost` and loopback addresses, where browsers keep `Secure` cookies over HTTP. */
function isLoopbackHost(hostname: string): boolean {
    return LOOPBACK.test(hostname) || hostname.toLowerCase().endsWith('.localhost');
}

/** Which reason to give when a login succeeded but the session was not kept. */
export function sessionNotKeptReason(
    location: Pick<Location, 'protocol' | 'hostname'> = window.location,
): SessionNotKeptReason {
    return location.protocol === 'http:' && !isLoopbackHost(location.hostname) ? 'insecure' : 'blocked';
}
