import { apiClient } from '@/clients/api.client';

let batch = null;

// Calls made in one macrotask share one GET. setTimeout, not a microtask: two navbar components
// can run their effects in different microtask flushes of the same task.
export function getBadge(name) {
    if (!batch) {
        const current = batch = { names: new Set() };
        current.promise = new Promise((resolve) => setTimeout(resolve, 0)).then(() => {
            batch = null;
            return apiClient.get('/user/badges', { params: { include: [...current.names].sort().join(',') } });
        }).then((res) => res.data);
    }
    batch.names.add(name);
    return batch.promise.then((data) => data[name]);
}
