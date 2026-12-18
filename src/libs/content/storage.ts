import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { posts, pages } from "./collections";
import { artifactName, digest, loadCollection } from "./loader";
import { createStore } from "./store";
import { ensureDirectory, pruneArtifacts } from "../../utils/cms-cache.mjs";
import type { Artifact, Collection, Entry, Source } from "./types";

const formatVersion = 2;
interface Manifest {
    version: number;
    buildId: string;
    compilerDigest: string;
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

async function readJson(path: string, checksum?: string) {
    try {
        const bytes = await readFile(path);
        if (checksum !== undefined && digest(bytes) !== checksum) return undefined;
        return JSON.parse(bytes.toString("utf8"));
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

async function compilerFingerprint(dir: string, getMathClass?: () => Promise<string | undefined>) {
    let fingerprint: string;
    try {
        fingerprint = await readFile(join(dir, "compiler.sha256"), "utf8");
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
        // No prebuild inputs: allow sharing within this snapshot only.
        return digest(randomUUID());
    }
    if (!/^[a-f0-9]{64}$/.test(fingerprint)) throw new Error("Invalid compiler fingerprint; run prebuild");
    return digest(JSON.stringify([fingerprint, await getMathClass?.()]));
}

export async function loadIndex(
    root: string, production: boolean, getLinks: () => FriendLink[],
    getMathClass?: () => Promise<string | undefined>,
) {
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
        const compilerDigest = production ? await compilerFingerprint(dir, getMathClass) : "";
        const index = {
            posts: createStore(posts, postEntries, buildId, compilerDigest),
            pages: createStore(pages, pageEntries, buildId, compilerDigest),
            links,
        };
        if (production) {
            // A failed write must not release the index lock while other
            // renames could still overwrite a retry's snapshot.
            const writes = await Promise.allSettled([
                atomicWrite(join(dir, "posts.json"), index.posts.values()),
                atomicWrite(join(dir, "pages.json"), index.pages.values()),
                atomicWrite(linksPath, links),
                pruneArtifacts(dir, "posts", new Set(postEntries.map(entry => entry.source.artifact))),
                pruneArtifacts(dir, "pages", new Set(pageEntries.map(entry => entry.source.artifact))),
            ]);
            for (const write of writes) {
                if (write.status === "rejected") throw write.reason;
            }
            // Publish last: the index is ready, even if no bodies exist yet.
            await atomicWrite(manifestPath, {
                version: formatVersion, buildId, compilerDigest,
                posts: sourceMap(posts, postEntries), pages: sourceMap(pages, pageEntries),
            } satisfies Manifest);
        }
        return index;
    }

    if (!production) return scan();
    await ensureDirectory(dir);
    return getOrCreate(manifestPath, async () => {
        const manifest: Manifest | undefined = await readJson(manifestPath);
        if (!manifest) return undefined;
        if (manifest.version !== formatVersion || !manifest.buildId || !/^[a-f0-9]{64}$/.test(manifest.compilerDigest)) {
            throw new Error("Incompatible CMS cache; run prebuild");
        }
        const [postEntries, pageEntries, links] = await Promise.all([
            restore(dir, posts, manifest.posts), restore(dir, pages, manifest.pages), readJson(linksPath),
        ]);
        if (!Array.isArray(links)) throw new Error("Invalid friend-links cache");
        return {
            posts: createStore(posts, postEntries, manifest.buildId, manifest.compilerDigest),
            pages: createStore(pages, pageEntries, manifest.buildId, manifest.compilerDigest),
            links: links as FriendLink[],
        };
    }, scan);
}

export function loadArtifact<M extends { draft: boolean }, K extends string | number>(
    root: string, compilerDigest: string, collection: Collection<M, K>, source: Source, compile: () => Promise<Artifact<M>>,
) {
    const path = join(root, ".cms-cache", collection.name, source.artifact);
    const record = join(root, ".cms-cache", ".integrity", collection.name, source.artifact);
    const key = digest(JSON.stringify([formatVersion, collection.name, source.artifact, source.digest, compilerDigest]));
    let reason = "missing record";
    return getOrCreate<Artifact<M>>(path, async () => {
        const stamp = await readJson(record);
        if (stamp?.key !== key || typeof stamp.checksum !== "string") {
            reason = stamp ? "key mismatch" : "missing or damaged record";
            return undefined;
        }
        reason = "missing or damaged artifact";
        const data = await readJson(path, stamp.checksum);
        if (data?.hastTree?.type !== "root" || !Array.isArray(data.hastTree.children)) return undefined;
        if (collection.name === "posts" && (typeof data.rssHtml !== "string" ||
            (data.toc !== null && (data.toc?.type !== "list" || !Array.isArray(data.toc.children))))) return undefined;
        if (process.env.AKI_TRACE) console.log(`[aki:hit] ${collection.name}/${source.file}`);
        return data;
    }, async () => {
        if (process.env.AKI_TRACE) console.log(`[aki:miss] ${collection.name}/${source.file}: ${reason}`);
        const data = await compile();
        const text = await atomicWrite(path, data);
        // Publish the checksum last. Any interrupted pair is a miss, not a hit.
        await atomicWrite(record, { key, checksum: digest(text) });
        return data;
    });
}
