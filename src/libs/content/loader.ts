import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { load } from "js-yaml";
import { extractFrontmatter, readFrontmatter } from "./frontmatter";
import type { Collection, Entry } from "./types";

export function digest(input: string | Uint8Array) {
    return createHash("sha256").update(input).digest("hex");
}

export function artifactName(key: string | number) {
    const value = String(key);
    const safe = /^[\w-]{1,160}$/.test(value) && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(value);
    return (safe ? value : `~${digest(value)}`) + ".json";
}

export function parseHeader<M extends { draft: boolean }, K extends string | number>(
    collection: Collection<M, K>, header: string,
) {
    return collection.schema.parse(load(header));
}

export function orderEntries<M extends { draft: boolean }, K extends string | number>(
    collection: Collection<M, K>, entries: Entry<M>[],
) {
    const names = new Map<string, string>();
    for (const { data, source } of entries) {
        const name = source.artifact.toLowerCase();
        const previous = names.get(name);
        if (previous) throw new Error(`Conflicting ${collection.name} key ${collection.key(data)}: ${previous} and ${source.file}`);
        names.set(name, source.file);
    }
    const compare = collection.compare;
    return compare ? entries.sort((a, b) => compare(a.data, b.data)) : entries;
}

export async function loadCollection<M extends { draft: boolean }, K extends string | number>(
    root: string, collection: Collection<M, K>, production: boolean,
): Promise<Entry<M>[]> {
    const directory = join(root, collection.name);
    const files = (await readdir(directory)).filter(file => file.endsWith(".md"));
    const entries: Entry<M>[] = [];

    async function read(file: string): Promise<Entry<M>> {
        const path = join(directory, file);
        try {
            const text = production ? await readFile(path, "utf8") : await readFrontmatter(path);
            const data = parseHeader(collection, production ? extractFrontmatter(text) : text);
            const artifact = artifactName(collection.key(data));
            return { data, source: { file, digest: digest(text), artifact } };
        } catch (error) {
            throw new Error(`${path}: ${error}`, { cause: error });
        }
    }

    // Bound open files and transient source buffers while preserving directory order.
    for (let i = 0; i < files.length; i += 10) {
        const batch = await Promise.all(files.slice(i, i + 10).map(read));
        entries.push(...batch);
    }
    const sorted = orderEntries(collection, entries);
    return production ? sorted.filter(entry => !entry.data.draft) : sorted;
}
