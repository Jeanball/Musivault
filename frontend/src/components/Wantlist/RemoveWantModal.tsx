import React from 'react';
import { useTranslation } from 'react-i18next';

interface Props {
    /** Title of the release just added to the collection. */
    title: string;
    onAnswer: (remove: boolean) => void;
}

/** Asks whether a release just added to the collection should leave the wantlist. Closing it keeps the want. */
const RemoveWantModal: React.FC<Props> = ({ title, onAnswer }) => {
    const { t } = useTranslation();

    return (
        <dialog className="modal modal-open">
            <div className="modal-box max-w-md">
                <h3 className="font-bold text-lg">{t('wantlist.removeOfferTitle', 'Remove it from your wantlist?')}</h3>
                <p className="mt-2 text-base-content/70 wrap-break-word">
                    {t('wantlist.removeOfferText', { title, defaultValue: '“{{title}}” is now in your collection and still on your wantlist.' })}
                </p>
                <div className="modal-action">
                    <button className="btn btn-ghost" onClick={() => onAnswer(false)}>
                        {t('wantlist.keepWant', 'Keep it')}
                    </button>
                    <button className="btn btn-primary" onClick={() => onAnswer(true)}>
                        {t('wantlist.remove', 'Remove')}
                    </button>
                </div>
            </div>
            <form method="dialog" className="modal-backdrop">
                <button onClick={() => onAnswer(false)}>{t('common.close')}</button>
            </form>
        </dialog>
    );
};

export default RemoveWantModal;
