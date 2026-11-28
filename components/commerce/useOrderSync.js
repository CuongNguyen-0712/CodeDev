import { useEffect, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";

import { commerceKeys } from "@/keys/commerce.keys";
import { useSyncOrder } from "@/mutations/premium.mutation";

export const SYNC_STATUSES = ['pending', 'expired', 'failed'];
const SYNC_LIMIT = 6;

/**
 * Money may have arrived without a webhook: ask the provider after each load of the order, at most
 * SYNC_LIMIT times per mount, and write its answer into the order cache.
 * `dataUpdatedAt` is the order query's; the sync's own cache write must not trigger another sync.
 * `minIntervalMs` spaces the syncs apart (default 0: one per load) so a fast poll cannot use them all up at once.
 */
export function useOrderSync(orderId, syncable, dataUpdatedAt, { minIntervalMs = 0 } = {}) {
    const queryClient = useQueryClient();
    const sync = useSyncOrder();
    const syncCalls = useRef(0);
    const ownWrite = useRef(0);
    const lastSync = useRef(0);
    useEffect(() => {
        if (!syncable || sync.isPending || dataUpdatedAt === ownWrite.current || syncCalls.current >= SYNC_LIMIT) return;
        if (Date.now() - lastSync.current < minIntervalMs) return;
        lastSync.current = Date.now();
        syncCalls.current += 1;
        sync.mutate(orderId, {
            onSuccess: (fresh) => {
                if (!fresh) return;
                queryClient.setQueryData(commerceKeys.order(orderId), fresh);
                ownWrite.current = queryClient.getQueryState(commerceKeys.order(orderId))?.dataUpdatedAt ?? 0;
            },
        });
    }, [syncable, dataUpdatedAt]); // eslint-disable-line react-hooks/exhaustive-deps -- runs per poll, not per mutation state
}
