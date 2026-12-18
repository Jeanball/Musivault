import { useCollectionContext } from '../../context/useCollectionContext';

export const useCollectionData = () => {
    return useCollectionContext();
};
