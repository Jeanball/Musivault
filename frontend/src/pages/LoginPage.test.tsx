import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import LoginPage from './LoginPage';
import { getAuthConfig, login, verify } from '../api/auth';
import { ApiError } from '../api/errors';
import { toastService } from '../utils/toast';

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key })
}));
vi.mock('../api/auth', () => ({
    login: vi.fn(),
    verify: vi.fn(),
    getAuthConfig: vi.fn().mockResolvedValue({ localAuthEnabled: true, signupEnabled: true, oidcEnabled: false, oidcProviderName: 'SSO' }),
    OIDC_LOGIN_URL: '/oidc'
}));
vi.mock('../utils/toast', () => ({ toastService: { success: vi.fn(), error: vi.fn() } }));
vi.mock('../components/Navigation/Footer', () => ({ default: () => null }));

async function submit() {
    render(<MemoryRouter><LoginPage /></MemoryRouter>);
    fireEvent.change(document.querySelector('input[name="identifier"]')!, { target: { value: 'me' } });
    fireEvent.change(document.querySelector('input[name="password"]')!, { target: { value: 'secret' } });
    fireEvent.submit(document.querySelector('form')!);
}

describe('LoginPage errors', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getAuthConfig).mockResolvedValue({ localAuthEnabled: true, signupEnabled: true, oidcEnabled: false, oidcProviderName: 'SSO' });
        vi.mocked(verify).mockResolvedValue({ status: true } as Awaited<ReturnType<typeof verify>>);
        vi.spyOn(console, 'log').mockImplementation(() => undefined);
    });

    it('says the session was not kept, and why, when the login worked but the browser dropped the cookie', async () => {
        vi.mocked(login).mockResolvedValue({} as Awaited<ReturnType<typeof login>>);
        vi.mocked(verify).mockResolvedValue({ status: false } as Awaited<ReturnType<typeof verify>>);

        await submit();

        // jsdom is on http://localhost, so the cookies-blocked wording applies; the HTTP wording is in sessionCookie.test.ts
        await waitFor(() => expect(toastService.error).toHaveBeenCalledWith('auth.sessionNotKept', { autoClose: 15000 }));
        expect(toastService.error).not.toHaveBeenCalledWith('auth.loginError');
    });

    it('shows the backend\'s message for a wrong password', async () => {
        vi.mocked(login).mockRejectedValue(new ApiError({ status: 401, message: 'x', serverMessage: 'Invalid credentials' }));

        await submit();

        await waitFor(() => expect(toastService.error).toHaveBeenCalledWith('Invalid credentials'));
    });

    it('says the server cannot be reached when the backend is down, not that the credentials are wrong', async () => {
        vi.mocked(login).mockRejectedValue(new ApiError({ status: 500, message: 'Request failed with status code 500' }));

        await submit();

        await waitFor(() => expect(toastService.error).toHaveBeenCalledWith('auth.serverUnavailable'));
        expect(toastService.error).not.toHaveBeenCalledWith('auth.loginError');
    });

    it('says the same for a network error', async () => {
        vi.mocked(login).mockRejectedValue(new ApiError({ status: 0, message: 'Network Error', isNetworkError: true }));

        await submit();

        await waitFor(() => expect(toastService.error).toHaveBeenCalledWith('auth.serverUnavailable'));
    });

    it('hides the local form and signup link when local auth is disabled with OIDC enabled', async () => {
        vi.mocked(getAuthConfig).mockResolvedValue({
            localAuthEnabled: false,
            signupEnabled: false,
            oidcEnabled: true,
            oidcProviderName: 'Authentik',
        });

        render(<MemoryRouter><LoginPage /></MemoryRouter>);

        await waitFor(() => {
            expect(document.querySelector('input[name="identifier"]')).toBeNull();
        });
        expect(document.querySelector('input[name="password"]')).toBeNull();
        expect(document.querySelector('button[type="submit"]')).toBeNull();
        expect(document.querySelector('a[href="/signup"]')).toBeNull();
        expect(document.querySelector('.divider')).toBeNull();
        expect(document.querySelector('button[type="button"]')?.textContent).toContain('auth.loginWith');
    });
});
