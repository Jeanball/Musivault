import React, { useState, useEffect } from 'react';
import { useParams, Link } from 'react-router';
import { useLatest } from '../hooks/useLatest';
import { useTranslation } from 'react-i18next';
import { Lock, ArrowLeft } from 'lucide-react';
import CollectionContent from '../components/Collection/CollectionContent';
import type { CollectionItem } from '../types/collection.types';
import { getSharedCollection } from '../api/public';
import { isApiError } from '../api/errors';

interface PublicCollectionPageProps {
    isAuthenticated?: boolean;
}

const PublicCollectionPage: React.FC<PublicCollectionPageProps> = ({ isAuthenticated = false }) => {
    const { shareId } = useParams<{ shareId: string }>();
    const { t } = useTranslation();
    const tRef = useLatest(t);
    const [collection, setCollection] = useState<CollectionItem[]>([]);
    const [username, setUsername] = useState<string>('');
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        const fetchPublicCollection = async () => {
            if (!shareId) return;

            try {
                const data = await getSharedCollection(shareId);
                setCollection(data.collection);
                setUsername(data.username);
            } catch (err) {
                if (isApiError(err) && err.status === 404) {
                    setError(tRef.current('publicCollection.notFound'));
                } else {
                    setError(tRef.current('publicCollection.failedLoad'));
                }
            } finally {
                setIsLoading(false);
            }
        };

        fetchPublicCollection();
    }, [shareId, tRef]);

    if (error) {
        return (
            <div className="flex flex-col items-center justify-center p-8">
                <div className="text-center">
                    <div className="flex justify-center mb-4">
                        <Lock size={48} />
                    </div>
                    <h2 className="text-2xl font-bold mb-2">{error}</h2>
                    <p className="text-base-content/70 mb-6">
                        {t('publicCollection.mayBePrivate')}
                    </p>
                    <Link to={isAuthenticated ? '/app' : '/login'} className="btn btn-primary">
                        {isAuthenticated ? t('common.goBack') : t('nav.signIn', 'Sign in')}
                    </Link>
                </div>
            </div>
        );
    }

    return (
        <div className="p-2 md:p-4">
            {/* Public Collection Header */}
            {!isLoading && (
                <div className="mb-6">
                    <div className="flex items-start gap-2 mb-4">
                        <Link
                            to={isAuthenticated ? '/app/discover' : '/'}
                            className="btn btn-ghost btn-circle shrink-0"
                            title="Go Back"
                        >
                            <ArrowLeft className="h-6 w-6" />
                        </Link>
                        <div className="text-center flex-1">
                            <h1 className="text-3xl md:text-4xl font-bold mb-2">
                                {t('publicCollection.collectionOf', { username })}
                            </h1>
                        </div>
                        {/* Spacer for visual balance */}
                        <div className="w-12 shrink-0"></div>
                    </div>
                </div>
            )}

            <CollectionContent
                collection={collection}
                isLoading={isLoading}
                readOnly={true}
            />
        </div>
    );
};

export default PublicCollectionPage;
