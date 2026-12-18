import { randomUUID } from "node:crypto";
import { access, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { posts, pages } from "./collections";
import { artifactName, digest, loadCollection } from "./loader";
import { createStore } from "./store";
import type { Artifact, Collection, Entry, Source } from "./types";

const formatVersion = 1;
interface Manifest {
    version: number;
    buildId: string;
    posts: Record<string, Source>;
    pages: Record<string, Source>;
}

async function atomicWrite(path: string, data: unknown) {
    const serialized = JSON.stringify(data);
    const temp = `${path}.${randomUUID()}.tmp`;
    try {
        await writeFile(temp, serialized, { flag: "wx" });
        await rename(temp, path);
        return serialized;
    } finally {
        await rm(temp, { force: true });
    }
}

async function readJson(path: string, verify?: (text: string) => Promise<void>) {
    try {
        const text = await readFile(path, "utf8");
        await verify?.(text);
        return JSON.parse(text);
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT" || error instanceof SyntaxError) return undefined;
        throw error;
    }
}

// A committed file is the readiness signal. Never assume a missing lock means
// the previous writer succeeded. Only the winner of mkdir may remove the lock.
async function getOrCreate<T>(path: string, read: () => Promise<T | undefined>, create: () => Promise<T>) {
    const lock = `${path}.lock`;
    const deadline = Date.now() + 120_000;
    const hit = await read();
    if (hit !== undefined) return hit;
    while (true) {
        try {
            await mkdir(lock);
            break;
        } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
            if (Date.now() >= deadline) throw new Error(`Timed out waiting for ${lock}`);
            await delay(30);
            const ready = await read();
            if (ready !== undefined) return ready;
        }
    }
    try {
        return (await read()) ?? await create();
    } finally {
        await rm(lock, { recursive: true });
    }
}

function sourceMap<M extends { draft: boolean }, K extends string | number>(
    collection: Collection<M, K>, entries: Entry<M>[],
) {
    return Object.fromEntries(entries.map(({ data, source }) => [collection.key(data), source]));
}

async function restore<M extends { draft: boolean }, K extends string | number>(
    dir: string, collection: Collection<M, K>, sources: Record<string, Source>,
): Promise<Entry<M>[]> {
    const rows = await readJson(join(dir, `${collection.name}.json`));
    if (!Array.isArray(rows)) throw new Error(`Invalid ${collection.name} metadata cache`);
    return rows.map(row => {
        const data = collection.schema.parse(row); // restores ISO dates
        const key = collection.key(data);
        const source = sources[String(key)];
        if (!source || typeof source.file !== "string" || basename(source.file) !== source.file ||
            !source.file.endsWith(".md") || source.artifact !== artifactName(key)) {
            throw new Error(`Invalid ${collection.name} manifest entry: ${key}`);
        }
        return { data, source };
    });
}

export function indexManifestPath(root: string) {
    return join(root, ".cms-cache", "manifest.json");
}

export async function loadIndex(root: string, production: boolean, getLinks: () => FriendLink[]) {
    const dir = join(root, ".cms-cache");
    const dataDir = join(root, "src/data");
    const manifestPath = indexManifestPath(root);
    const linksPath = join(dir, "friend-links.json");

    async function scan() {
        const [postEntries, pageEntries] = await Promise.all([
            loadCollection(dataDir, posts, production), loadCollection(dataDir, pages, production),
        ]);
        const links = getLinks();
        const buildId = randomUUID();
        const index = { posts: createStore(posts, postEntries, buildId), pages: createStore(pages, pageEntries, buildId), links };
        if (production) {
            // A failed write must not release the index lock while other
            // renames could still overwrite a retry's snapshot.
            const writes = await Promise.allSettled([
                atomicWrite(join(dir, "posts.json"), index.posts.values()),
                atomicWrite(join(dir, "pages.json"), index.pages.values()),
                atomicWrite(linksPath, links),
                mkdir(join(dir, "posts"), { recursive: true }),
                mkdir(join(dir, "pages"), { recursive: true }),
                mkdir(join(dir, ".integrity"), { recursive: true }),
            ]);
            for (const write of writes) {
                if (write.status === "rejected") throw write.reason;
            }
            // Publish last: the index is ready, even if no bodies exist yet.
            await atomicWrite(manifestPath, {
                version: formatVersion, buildId,
                posts: sourceMap(posts, postEntries), pages: sourceMap(pages, pageEntries),
            } satisfies Manifest);
        }
        return index;
    }

    if (!production) return scan();
    await mkdir(dir, { recursive: true });
    return getOrCreate(manifestPath, async () => {
        const manifest: Manifest | undefined = await readJson(manifestPath);
        if (!manifest) return undefined;
        if (manifest.version !== formatVersion || !manifest.buildId) throw new Error("Incompatible CMS cache; run prebuild");
        const [postEntries, pageEntries, links] = await Promise.all([
            restore(dir, posts, manifest.posts), restore(dir, pages, manifest.pages), readJson(linksPath),
        ]);
        if (!Array.isArray(links)) throw new Error("Invalid friend-links cache");
        return {
            posts: createStore(posts, postEntries, manifest.buildId),
            pages: createStore(pages, pageEntries, manifest.buildId),
            links: links as FriendLink[],
        };
    }, scan);
}

export function loadArtifact<M extends { draft: boolean }, K extends string | number>(
    root: string, buildId: string, collection: Collection<M, K>, source: Source, compile: () => Promise<Artifact<M>>,
) {
    const path = join(root, ".cms-cache", collection.name, source.artifact);
    // Empty commit markers keep the JSON payload unchanged. A swapped file,
    // partial write, or artifact left by a lost manifest has no matching marker.
    const identity = JSON.stringify([buildId, collection.name, source.artifact, source.digest]);
    const marker = (text: string) => join(root, ".cms-cache", ".integrity", digest(identity + text));
    return getOrCreate<Artifact<M>>(path, async () => {
        const data = await readJson(path, text => access(marker(text)));
        if (data?.hastTree?.type !== "root" || !Array.isArray(data.hastTree.children)) return undefined;
        if (collection.name === "posts" && (typeof data.rssHtml !== "string" ||
            (data.toc !== null && (data.toc?.type !== "list" || !Array.isArray(data.toc.children))))) return undefined;
        return data;
    }, async () => {
        const data = await compile();
        const text = await atomicWrite(path, data);
        await writeFile(marker(text), "");
        return data;
    });
}
