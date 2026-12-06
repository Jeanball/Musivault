import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { getCustomFields } from '../../api/customFields';
import { updateCollectionItem } from '../../api/collection';
import { toastService } from '../../utils/toast';
import type { CustomFieldDefinition } from '../../types/customFields.types';
import { normalizeCustomFieldValues } from '../../utils/customFields';
import FieldRow from './FieldRow';

interface CustomFieldsEditorProps {
    itemId: string;
    values: Record<string, string> | Map<string, string> | null | undefined;
    onUpdate: (values: Record<string, string>) => void;
    /** Read the values on the detail page; editing happens in the edit modal. */
    readOnly?: boolean;
}

const CustomFieldsEditor: React.FC<CustomFieldsEditorProps> = ({
    itemId,
    values,
    onUpdate,
    readOnly = false,
}) => {
    const { t } = useTranslation();
    const [definitions, setDefinitions] = useState<CustomFieldDefinition[]>([]);
    const [localValues, setLocalValues] = useState<Record<string, string>>({});
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);

    const initialValues = useMemo(() => normalizeCustomFieldValues(values), [values]);

    useEffect(() => {
        setLocalValues(initialValues);
    }, [initialValues]);

    useEffect(() => {
        getCustomFields()
            .then(setDefinitions)
            .catch((error) => console.error('Failed to fetch custom field definitions:', error))
            .finally(() => setIsLoading(false));
    }, []);

    const isDirty = useMemo(() => {
        return definitions.some((field) => {
            const initialVal = initialValues[field._id] || '';
            const localVal = localValues[field._id] || '';
            return initialVal !== localVal;
        });
    }, [definitions, initialValues, localValues]);

    const handleSave = async (e?: React.FormEvent) => {
        if (e) {
            e.preventDefault();
        }

        setIsSaving(true);
        const startTime = Date.now();

        try {
            const updated = await updateCollectionItem(itemId, { customFields: localValues });

            // Minimum loading duration of 400ms so the user sees the spinner feedback clearly
            const elapsedTime = Date.now() - startTime;
            if (elapsedTime < 400) {
                await new Promise((resolve) => setTimeout(resolve, 400 - elapsedTime));
            }

            const savedValues = normalizeCustomFieldValues(updated.customFields);
            onUpdate(savedValues);
            toastService.success(t('customFields.valueSaved'));
        } catch (error) {
            console.error('Failed to save custom field values:', error);
            toastService.error(t('customFields.failedSaveValue'));
            setLocalValues(initialValues);
        } finally {
            setIsSaving(false);
        }
    };

    if (isLoading) {
        return (
            <FieldRow label={t('customFields.title')}>
                <span className="loading loading-spinner loading-xs"></span>
            </FieldRow>
        );
    }

    if (definitions.length === 0) {
        return null;
    }

    if (readOnly) {
        return (
            <>
                {definitions.map((field) => (
                    <FieldRow key={field._id} label={field.name}>
                        {initialValues[field._id]
                            ? <span className="min-w-0 max-w-full whitespace-pre-wrap wrap-break-word">{initialValues[field._id]}</span>
                            : <span className="text-base-content/40">—</span>}
                    </FieldRow>
                ))}
            </>
        );
    }

    return (
        <form onSubmit={handleSave}>
            {definitions.map((field) => (
                <FieldRow key={field._id} label={field.name}>
                    {field.type === 'textarea' ? (
                        <textarea
                            className="textarea textarea-sm w-full h-16"
                            value={localValues[field._id] || ''}
                            placeholder={field.placeholder || undefined}
                            onChange={(e) =>
                                setLocalValues((prev) => ({
                                    ...prev,
                                    [field._id]: e.target.value,
                                }))
                            }
                            disabled={isSaving}
                        />
                    ) : (
                        <input
                            type="text"
                            className="input input-sm w-full"
                            value={localValues[field._id] || ''}
                            placeholder={field.placeholder || undefined}
                            onChange={(e) =>
                                setLocalValues((prev) => ({
                                    ...prev,
                                    [field._id]: e.target.value,
                                }))
                            }
                            disabled={isSaving}
                        />
                    )}
                </FieldRow>
            ))}

            {isDirty && (
                <div className="flex justify-end py-2">
                    <button
                        type="submit"
                        className="btn btn-primary btn-sm flex items-center gap-2 min-w-28"
                        disabled={isSaving}
                    >
                        {isSaving ? (
                            <>
                                <span className="loading loading-spinner loading-xs text-primary-content"></span>
                                <span>{t('common.save')}</span>
                            </>
                        ) : (
                            <span>{t('common.save')}</span>
                        )}
                    </button>
                </div>
            )}
        </form>
    );
};

export default CustomFieldsEditor;
