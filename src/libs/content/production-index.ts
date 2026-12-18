import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { indexManifestPath, loadIndex } from "./storage";

type Index = Awaited<ReturnType<typeof loadIndex>>;
type Snapshot = { revision: string; index: Index };
type State = { ready: Snapshot } | { pending: Promise<Snapshot> };

// Next may evaluate multiple copies of this module in one build worker.
const registryKey = Symbol.for("aki.production.index.v1");
const host = globalThis as typeof globalThis & { [registryKey]?: Map<string, State> };
const registry = host[registryKey] ??= new Map();

async function revision(path: string) {
    try {
        const { dev, ino, size, mtimeNs, ctimeNs } = await stat(path, { bigint: true });
        return `${dev}:${ino}:${size}:${mtimeNs}:${ctimeNs}`;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
        throw error;
    }
}

async function matchesPublication(path: string, after: string, index: Index) {
    // On first publication there was no file identity to compare. Check that
    // the manifest still names our build and wasn't replaced during the read.
    try {
        const { buildId } = JSON.parse(await readFile(path, "utf8"));
        return buildId === index.posts.buildId && after === await revision(path);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
        throw error;
    }
}

async function refresh(root: string, getLinks: () => FriendLink[], before: string | undefined): Promise<Snapshot> {
    const path = indexManifestPath(root);
    for (let attempt = 0; attempt < 2; attempt++) {
        try {
            const index = await loadIndex(root, true, getLinks, async () => {
                // The transformed StyleX class is part of the cached formula HAST.
                const { mathClassName } = await import("../rehype-extension/rehype-mathjax-plus");
                return mathClassName;
            });
            const after = await revision(path);
            if (after && (before === after || (!before && await matchesPublication(path, after, index)))) {
                return { revision: after, index };
            }
        } catch (error) {
            // A concurrent replacement can also interrupt a metadata read.
            // Don't hide a real validation, permissions or I/O error.
            if (before === await revision(path)) throw error;
        }
        if (attempt === 0) before = await revision(path);
    }
    throw new Error(`CMS index changed repeatedly while loading ${path}`);
}

export async function getProductionIndex(root: string, getLinks: () => FriendLink[]): Promise<Index> {
    const key = resolve(root);
    const path = indexManifestPath(key);
    // Share restores, not a stat sampled before this caller arrived. Never
    // let a delayed version check displace a newer in-flight or ready state.
    while (true) {
        const observed = registry.get(key);
        const before = await revision(path);
        const state = registry.get(key);
        if (state && "pending" in state) {
            const snapshot = await state.pending;
            if (snapshot.revision === before) return snapshot.index;
            continue;
        }
        if (state && state.ready.revision === before) return state.ready.index;
        if (state !== observed) continue;

        const pending = refresh(key, getLinks, before);
        registry.set(key, { pending });
        try {
            const ready = await pending;
            registry.set(key, { ready });
            return ready.index;
        } catch (error) {
            registry.delete(key);
            throw error;
        }
    }
}
