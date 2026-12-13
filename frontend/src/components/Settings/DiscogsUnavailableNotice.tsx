import React from 'react';
import { Check, Circle, Disc3 } from 'lucide-react';
import { useTranslation } from 'react-i18next';

/** Where administrators read how to set `ENCRYPTION_KEY`. */
const ENCRYPTION_KEY_DOCS_URL = 'https://github.com/Jeanball/Musivault/blob/develop/docs/configuration.md#encryption_key';

interface Props {
    /** Administrators are told what to set; members are told to ask an administrator. */
    isAdmin: boolean;
    /** `settings` is the Discogs section of Settings; `wantlist` adds that wants kept in Musivault still work. */
    variant: 'settings' | 'wantlist';
    /**
     * Administrators only, when the server told us: which of the other Discogs variables are set. Given, the
     * notice is a checklist of what is configured and what is left; left out, it just names `ENCRYPTION_KEY`.
     */
    setup?: { apiKey: boolean; serverToken: boolean };
}

interface SetupRow {
    name: string;
    isSet: boolean;
    text: string;
}

/**
 * Says why Discogs accounts can't be connected on this server (no `ENCRYPTION_KEY`), in place of the
 * connection controls. Members can't fix it, so only administrators are told which variables to set.
 */
const DiscogsUnavailableNotice: React.FC<Props> = ({ isAdmin, variant, setup }) => {
    const { t } = useTranslation();

    const rows: SetupRow[] | null = isAdmin && setup ? [
        {
            name: 'ENCRYPTION_KEY',
            isSet: false,
            text: t('discogsAccount.setupKey', 'Required. Set it to a long random string, then restart Musivault. Without it nobody can connect a Discogs account.')
        },
        {
            name: 'DISCOGS_KEY, DISCOGS_SECRET',
            isSet: setup.apiKey,
            text: setup.apiKey
                ? t('discogsAccount.setupApiKeySet', 'Set: searching Discogs and release details work.')
                : t('discogsAccount.setupApiKeyMissing', 'Not set: searching Discogs and adding records fail. Create a consumer key and secret under Discogs → Settings → Developers.')
        },
        {
            name: 'DISCOGS_PAT',
            isSet: setup.serverToken,
            text: setup.serverToken
                ? t('discogsAccount.setupPatSet', 'Set: once the key is set, administrators can use the server\'s Discogs account, and per-condition prices work.')
                : t('discogsAccount.setupPatMissing', 'Optional: the server\'s Discogs personal access token, so administrators can use its account without pasting one. Without it, each user pastes their own token in Settings → Discogs.')
        }
    ] : null;

    return (
        <div role="status" className="alert alert-info mb-4 text-sm" data-testid="discogs-unavailable">
            <Disc3 size={18} aria-hidden="true" />
            <div className="flex-1 min-w-0">
                <p>
                    {isAdmin
                        ? t('discogsAccount.unavailableAdmin', 'Discogs accounts can\'t be connected until the server has an encryption key. Set ENCRYPTION_KEY to a long random string in the server environment and restart Musivault.')
                        : t('discogsAccount.unavailableMember', 'Syncing with Discogs isn\'t turned on on this server. Ask your administrator to turn it on.')}
                </p>
                {rows && (
                    <ul className="mt-2 flex flex-col gap-1.5" data-testid="discogs-setup">
                        {rows.map(row => (
                            <li key={row.name} className="flex items-start gap-2">
                                {row.isSet
                                    ? <Check size={16} className="mt-0.5 shrink-0" aria-label={t('discogsAccount.setupSet', 'Set')} />
                                    : <Circle size={16} className="mt-0.5 shrink-0" aria-label={t('discogsAccount.setupNotSet', 'Not set')} />}
                                <span><code className="font-mono font-semibold">{row.name}</code>: {row.text}</span>
                            </li>
                        ))}
                    </ul>
                )}
                {variant === 'wantlist' && (
                    <p className="mt-1">{t('wantlist.localStillWorks', 'You can still keep your own wantlist here: look up a record and add it to your wantlist.')}</p>
                )}
            </div>
            {isAdmin && (
                <a href={ENCRYPTION_KEY_DOCS_URL} target="_blank" rel="noopener noreferrer" className="btn btn-sm">
                    {t('discogsAccount.unavailableDocs', 'How to set it')}
                </a>
            )}
        </div>
    );
};

export default DiscogsUnavailableNotice;
