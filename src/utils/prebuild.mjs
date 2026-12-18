import { createHash, randomUUID } from "node:crypto";
import { readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ensureDirectory, prepareCache } from "./cms-cache.mjs";

const files_to_remove = [
	".friend-link.cms.json",
	".post-data.cms.json",
	".page-data.cms.json",
	".master.cms.lock",
	".loading.cms.lock",
];

// Relative names and content hashes only: a checkout or touch must not invalidate
// compiled Markdown. Include the lockfile and patches conservatively.
async function compilerDigest() {
    const inputs = [
        "src/libs/markdown-compiler.ts", "src/libs/content/compiler.ts", "src/libs/content/collections.ts",
        "pnpm-lock.yaml", "pnpm-workspace.yaml", "next.config.ts",
    ];
    for (const [dir, pattern] of [
        ["src/libs/markdown-extension", /^remark-.*\.ts$/],
        ["src/libs/rehype-extension", /\.ts$/],
        ["patches", /\.patch$/],
    ]) {
        for (const name of await readdir(dir)) {
            if (pattern.test(name)) inputs.push(`${dir}/${name}`);
        }
    }
    const hashes = await Promise.all(inputs.sort().map(async file =>
        [file, createHash("sha256").update(await readFile(file)).digest("hex")]));
    return createHash("sha256").update(JSON.stringify([process.version, hashes])).digest("hex");
}

const cache = join(process.cwd(), ".cms-cache");
if (process.argv.includes("--clean")) {
    await ensureDirectory(cache);
    await rm(cache, { recursive: true, force: true });
} else {
    await prepareCache(cache);
    const fingerprint = await compilerDigest();
    const temp = join(cache, `compiler.json.${randomUUID()}.tmp`);
    await writeFile(temp, fingerprint, { flag: "wx" });
    await rename(temp, join(cache, "compiler.sha256"));
}
await Promise.all(files_to_remove.map(file => rm(file, { force: true })));
