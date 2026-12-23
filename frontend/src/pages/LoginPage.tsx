import React, { useState, useEffect } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { MusivaultMark } from '../components/Common/BrandIcons';
import { useLatest } from '../hooks/useLatest';
import { useTranslation } from 'react-i18next';
import Footer from "../components/Navigation/Footer";
import { toastService } from "../utils/toast";
import { login, verify, OIDC_LOGIN_URL } from "../api/auth";
import { useAuthConfig } from "../hooks/useAuthConfig";
import { isApiError, isServerUnavailable } from "../api/errors";
import { sessionNotKeptReason } from "../utils/sessionCookie";

// Interface for the form state
interface LoginFormState {
    identifier: string;
    password: string;
}


const LoginPage: React.FC = () => {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const { t } = useTranslation();
    const tRef = useLatest(t);
    const [inputValue, setInputValue] = useState<LoginFormState>({ identifier: "", password: "", });
    const { config } = useAuthConfig();
    const { localAuthEnabled, oidcEnabled, oidcProviderName, signupEnabled } = config;
    const showLocalForm = localAuthEnabled || !oidcEnabled;
    const { identifier, password } = inputValue;

    useEffect(() => {
        // Check for OIDC error in URL
        const error = searchParams.get('error');
        if (error === 'oidc_failed') {
            toastService.error(tRef.current('auth.ssoFailed'));
        }
    }, [searchParams, tRef]);

    const handleOnChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        setInputValue({
            ...inputValue,
            [name]: value,
        });
    };

    const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        try {
            await login(inputValue);
            // The password was right, but a browser that refused the cookie (plain HTTP, or cookies blocked)
            // would send the user straight back here with no explanation.
            const session = await verify();
            if (!session.status) {
                toastService.error(
                    t(sessionNotKeptReason() === 'insecure' ? 'auth.sessionNotKeptInsecure' : 'auth.sessionNotKept'),
                    { autoClose: 15000 },
                );
            } else {
                navigate("/app", { state: { showLoginSuccess: true } });
            }

        } catch (error) {
            console.log(error);
            if (isServerUnavailable(error)) {
                toastService.error(t('auth.serverUnavailable', 'Cannot reach the server. Try again in a moment.'));
            } else {
                const serverMessage = isApiError(error) ? error.serverMessage : undefined;
                toastService.error(serverMessage || t('auth.loginError', 'Invalid credentials'));
            }
        }

        setInputValue({
            identifier: "",
            password: "",
        });
    };

    const handleSSOLogin = () => {
        window.location.href = OIDC_LOGIN_URL;
    };

    return (
        <div className="flex flex-col min-h-screen">
            <div className="flex-1 hero bg-base-200">
                <div className="card shrink-0 w-full max-w-md shadow-card bg-base-100">
                    <form className="card-body" onSubmit={handleSubmit}>
                        <div className="flex flex-col items-center mb-4">
                            <MusivaultMark className="w-16 h-16 mb-2" />
                            <h1 className="font-brand text-4xl leading-none tracking-wide bg-clip-text text-transparent bg-linear-to-r from-primary to-secondary">MUSIVAULT</h1>
                        </div>
                        <h2 className="card-title text-xl font-semibold self-center">{t('auth.login')}</h2>
                        {showLocalForm && (
                            <>
                                <div className="flex flex-col">
                                    <label className="label" htmlFor="identifier">
                                        <span className="text-sm">{t('auth.emailOrUsername')}</span>
                                    </label>
                                    <input
                                        id="identifier"
                                        type="text"
                                        name="identifier"
                                        value={identifier}
                                        placeholder={t('auth.enterUsernameOrEmail')}
                                        onChange={handleOnChange}
                                        className="input w-full"
                                        required
                                    />
                                </div>
                                <div className="flex flex-col">
                                    <label className="label" htmlFor="password">
                                        <span className="text-sm">{t('auth.password')}</span>
                                    </label>
                                    <input
                                        id="password"
                                        type="password"
                                        name="password"
                                        value={password}
                                        placeholder={t('auth.enterPassword')}
                                        onChange={handleOnChange}
                                        className="input w-full"
                                        required
                                    />
                                </div>
                                <div className="flex flex-col mt-6">
                                    <button type="submit" className="btn btn-primary">{t('auth.login')}</button>
                                </div>
                            </>
                        )}

                        {oidcEnabled && (
                            <>
                                {showLocalForm && <div className="divider">{t('common.or')}</div>}
                                <button
                                    type="button"
                                    onClick={handleSSOLogin}
                                    className={showLocalForm ? "btn btn-outline btn-secondary" : "btn btn-primary mt-6"}
                                >
                                    <svg xmlns="http://www.w3.org/2000/svg" className="h-5 w-5 mr-2" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z" />
                                    </svg>
                                    {t('auth.loginWith', { provider: oidcProviderName })}
                                </button>
                            </>
                        )}

                        {showLocalForm && signupEnabled && (
                            <div className="text-center mt-4">
                                <span className="text-sm">
                                    {t('auth.noAccount')}{" "}
                                    <Link to="/signup" className="link link-primary">{t('auth.signup')}</Link>
                                </span>
                            </div>
                        )}
                    </form>
                </div>
            </div>
            <Footer />
        </div>
    );
};

export default LoginPage;
