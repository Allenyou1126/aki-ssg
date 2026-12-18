import { posts, pages } from "./collections";
import { artifactName, orderEntries, parseHeader } from "./loader";
import { createStore } from "./store";
import type { Collection, CompiledPage, Entry, Source } from "./types";

export type Header = { frontmatter: string; digest: string };
type Headers = Record<string, Header>;

interface Snapshot<M extends { draft: boolean }, K extends string | number> {
    files: Map<string, { header: Header; entry: Entry<M> }>;
    store: ReturnType<typeof createStore<M, K>>;
}

function update<M extends { draft: boolean }, K extends string | number>(
    collection: Collection<M, K>, headers: Headers, previous?: Snapshot<M, K>,
): Snapshot<M, K> {
    const files: Snapshot<M, K>["files"] = new Map();
    const entries: Entry<M>[] = [];
    let changed = false;
    for (const [path, header] of Object.entries(headers)) {
        const old = previous?.files.get(path);
        if (old && old.header.digest === header.digest && old.header.frontmatter === header.frontmatter) {
            files.set(path, old);
            entries.push(old.entry);
            continue;
        }
        changed = true;
        try {
            const file = path.slice(path.lastIndexOf("/") + 1);
            const data = old && old.header.frontmatter === header.frontmatter
                ? old.entry.data : parseHeader(collection, header.frontmatter);
            const source = { file, digest: header.digest, artifact: artifactName(collection.key(data)) };
            const entry = { data, source };
            files.set(path, { header, entry });
            entries.push(entry);
        } catch (error) {
            throw new Error(`${path}: ${error}`, { cause: error });
        }
    }
    if (previous && !changed && previous.files.size === files.size) return previous;
    return { files, store: createStore(collection, orderEntries(collection, entries)) };
}

// A Source is reused only for the same collection, path and digest. Object
// identity also distinguishes deletion followed by re-adding identical text.
type Cached = { value: CompiledPage; bytes: number };
type Task = { promise: Promise<CompiledPage>; retain: boolean };
interface DevState {
    posts?: Snapshot<PostMetadata, number>;
    pages?: Snapshot<PageMetadata, string>;
    schema?: string;
    compiler?: string;
    active: Set<Source>;
    pending: Map<Source, Task>;
    recent: Map<Source, Cached>;
    bytes: number;
    maxEntries: number;
    maxBytes: number;
}

export function createDevState(maxEntries = 32, maxBytes = 32 * 1024 * 1024): DevState {
    return { active: new Set(), pending: new Map(), recent: new Map(), bytes: 0, maxEntries, maxBytes };
}

function evict(state: DevState, source: Source) {
    state.bytes -= state.recent.get(source)?.bytes ?? 0;
    state.recent.delete(source);
}

export type DevCache = <T extends CompiledPage>(source: Source, retain: boolean, load: () => Promise<T>) => Promise<T>;

function cacheFor(state: DevState, compiler: string): DevCache {
    return async function get<T extends CompiledPage>(source: Source, retain: boolean, load: () => Promise<T>) {
        if (state.compiler !== compiler || !state.active.has(source)) throw new Error(`Stale preview: ${source.file}`);
        const hit = state.recent.get(source);
        if (hit) {
            if (retain) {
                state.recent.delete(source);
                state.recent.set(source, hit);
            }
            return hit.value as T;
        }
        const existing = state.pending.get(source);
        if (existing) {
            existing.retain ||= retain;
            return existing.promise as Promise<T>;
        }
        const task = { promise: load(), retain };
        state.pending.set(source, task);
        try {
            const value = await task.promise;
            if (task.retain && state.pending.get(source) === task) {
                const bytes = Buffer.byteLength(JSON.stringify(value));
                if (bytes <= state.maxBytes) {
                    state.recent.set(source, { value, bytes });
                    state.bytes += bytes;
                    while (state.recent.size > state.maxEntries || state.bytes > state.maxBytes) {
                        evict(state, state.recent.keys().next().value!);
                    }
                }
            }
            return value;
        } finally {
            if (state.pending.get(source) === task) state.pending.delete(source);
        }
    };
}

export function syncDevIndex(state: DevState, postHeaders: Headers, pageHeaders: Headers, compiler: string, schema: string) {
    const sameSchema = schema === state.schema;
    const nextPosts = update(posts, postHeaders, sameSchema ? state.posts : undefined);
    const nextPages = update(pages, pageHeaders, sameSchema ? state.pages : undefined);
    // Publish both collections only after validation. A failed batch cannot
    // expose half of a rename or invalidate the last good snapshot.
    const active = new Set<Source>();
    for (const { entry } of nextPosts.files.values()) active.add(entry.source);
    for (const { entry } of nextPages.files.values()) active.add(entry.source);
    for (const source of state.active) {
        if (state.compiler !== compiler || !active.has(source)) {
            evict(state, source);
            state.pending.delete(source);
        }
    }
    Object.assign(state, { posts: nextPosts, pages: nextPages, schema, compiler, active });
    return { posts: nextPosts.store, pages: nextPages.store, cache: cacheFor(state, compiler) };
}
