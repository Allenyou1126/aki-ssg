import type { Collection, Entry } from "./types";

export function createStore<M extends { draft: boolean }, K extends string | number>(
    collection: Collection<M, K>, entries: Entry<M>[], buildId?: string, compilerDigest?: string,
) {
    const byKey = new Map(entries.map(entry => [collection.key(entry.data), entry]));
    return {
        buildId,
        compilerDigest,
        get: (key: K) => byKey.get(key),
        keys: () => Array.from(byKey.keys()),
        values: () => entries.map(entry => entry.data),
        slice: (start: number, end: number) => entries.slice(start, end).map(entry => entry.data),
    };
}
