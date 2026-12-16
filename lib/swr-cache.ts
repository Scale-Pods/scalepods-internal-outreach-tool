/**
 * Small in-memory cache for slow, read-only campaign queries.
 * Fresh values are returned as they are. Older ones (up to `maxStaleMs`) are
 * returned immediately while a new copy loads in the background. Concurrent
 * callers share one load. Per server instance; callers must not mutate results.
 */
type Entry = { value?: unknown; at: number; pending?: Promise<unknown> };

const store = new Map<string, Entry>();
const MAX_ENTRIES = 100;

export function swrCache<T>(key: string, load: () => Promise<T>, freshMs = 60_000, maxStaleMs = 300_000): Promise<T> {
    const entry: Entry = store.get(key) ?? { at: 0 };
    const age = entry.at ? Date.now() - entry.at : Infinity;
    if (age < freshMs) return Promise.resolve(entry.value as T);

    if (!entry.pending) {
        entry.pending = load()
            .then(value => {
                entry.value = value;
                entry.at = Date.now();
                return value;
            })
            .finally(() => { entry.pending = undefined; });
        if (!store.has(key) && store.size >= MAX_ENTRIES) store.delete(store.keys().next().value!);
        store.set(key, entry);
    }

    if (age < maxStaleMs) {
        entry.pending.catch(error => console.error(`[swr-cache] refresh failed for ${key}:`, error?.message || error));
        return Promise.resolve(entry.value as T);
    }
    return entry.pending as Promise<T>;
}

/** Call after a write, so the next read reloads. Clears this server instance only. */
export function clearSwrCache(): void {
    store.clear();
}
