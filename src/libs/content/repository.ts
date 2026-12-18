import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { extractFrontmatter } from "./frontmatter";
import { digest } from "./loader";
import { loadArtifact } from "./storage";
import type { DevCache } from "./dev-store";
import type { Artifact, Collection, Entry, Source } from "./types";

export function createRepository<M extends { draft: boolean }, K extends string | number>(
    root: string, production: boolean, collection: Collection<M, K>,
    store: { buildId?: string; get(key: K): Entry<M> | undefined },
    compile: (text: string) => Promise<Artifact<M>> = collection.compile,
    devCache?: DevCache,
) {
    const pending = new Map<K, Promise<Artifact<M>>>();

    async function load(source: Source) {
        const path = join(root, "src/data", collection.name, source.file);
        async function render() {
            const text = await readFile(path, "utf8");
            if (digest(production || devCache ? text : extractFrontmatter(text)) !== source.digest) {
                throw new Error(`Source changed since indexing; ${production ? "rebuild" : "refresh"} to retry`);
            }
            if (process.env.NODE_ENV === "development" && process.env.AKI_TRACE) {
                console.log(`[aki:compile] ${process.pid} ${collection.name}/${source.file}`);
            }
            return compile(text);
        }
        try {
            if (!production) return await render();
            if (!store.buildId) throw new Error("Missing CMS build ID");
            return await loadArtifact(root, store.buildId, collection, source, render);
        } catch (error) {
            throw new Error(`${path}: ${error}`, { cause: error });
        }
    }

    return async function get(key: K, retain = true) {
        const entry = store.get(key);
        if (!entry) throw new Error(`Unknown ${collection.name} entry: ${key}`);
        if (devCache) return devCache(entry.source, retain, () => load(entry.source));
        const current = pending.get(key);
        if (current) return current;
        const task = load(entry.source);
        pending.set(key, task);
        try {
            const result = await task;
            // Only the request-scoped dev index retains successful results.
            if (production) pending.delete(key);
            return result;
        } catch (error) {
            pending.delete(key);
            throw error;
        }
    };
}
