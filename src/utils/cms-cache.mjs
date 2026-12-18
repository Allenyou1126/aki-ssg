import { lstat, mkdir, readdir, rmdir, unlink } from "node:fs/promises";
import { join } from "node:path";

const artifact = /^(?:[\w-]{1,160}|~[a-f0-9]{64})\.json$/;
const temporary = /^(?:[\w-]{1,160}|~[a-f0-9]{64})\.json\.[a-f0-9-]{36}\.tmp$/;
const legacyMarker = /^[a-f0-9]{64}$/;

/** @param {string} path */
export async function ensureDirectory(path) {
    try {
        await mkdir(path);
    } catch (error) {
        if (error.code !== "EEXIST") throw error;
        if (!(await lstat(path)).isDirectory()) throw new Error(`CMS cache path is not a directory: ${path}`);
    }
}

// Only prebuild owns stale locks. Never run this from a concurrent Next worker.
/** @param {string} dir */
export async function prepareCache(dir) {
    for (const subdir of ["", ".integrity", "posts", "pages", ".integrity/posts", ".integrity/pages"]) {
        const path = join(dir, subdir);
        await ensureDirectory(path);
        if (!subdir) {
            await unlink(join(dir, "manifest.json")).catch(error => {
                if (error.code !== "ENOENT") throw error;
            });
        }
        for (const item of await readdir(path, { withFileTypes: true })) {
            const file = join(path, item.name);
            if (item.isSymbolicLink()) throw new Error(`Unexpected symlink in CMS cache: ${file}`);
            if (item.isFile() && temporary.test(item.name)) await unlink(file);
            if (item.isDirectory() && item.name.endsWith(".lock") && artifact.test(item.name.slice(0, -5))) {
                await rmdir(file); // never recurse into unexpected data
            }
            if (subdir === ".integrity" && item.isFile() && legacyMarker.test(item.name) &&
                (await lstat(file)).size === 0) await unlink(file);
        }
    }
}

/**
 * Called under the index lock, before the manifest makes this build visible.
 * @param {string} dir
 * @param {"posts" | "pages"} collection
 * @param {Set<string>} live
 */
export async function pruneArtifacts(dir, collection, live) {
    await ensureDirectory(join(dir, ".integrity"));
    for (const base of [dir, join(dir, ".integrity")]) {
        const path = join(base, collection);
        await ensureDirectory(path);
        for (const item of await readdir(path, { withFileTypes: true })) {
            if (item.isFile() && artifact.test(item.name) && !live.has(item.name)) {
                await unlink(join(path, item.name));
            }
        }
    }
}
