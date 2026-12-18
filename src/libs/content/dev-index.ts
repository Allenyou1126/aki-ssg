import { createDevState, syncDevIndex, type Header } from "./dev-store";
import { digest } from "./loader";

const postHeaders = import.meta.glob<Header>("/src/data/posts/*.md", {
    query: "?aki-index", eager: true, import: "default",
});
const pageHeaders = import.meta.glob<Header>("/src/data/pages/*.md", {
    query: "?aki-index", eager: true, import: "default",
});

const compiler = import.meta.glob<string>([
    "../markdown-compiler.ts", "./compiler.ts",
    "../markdown-extension/remark-*.ts", "../rehype-extension/*.ts",
], { query: "?aki-revision", eager: true, import: "default" });
const schema = import.meta.glob<string>(["./schemas.ts", "./collections.ts"], {
    query: "?aki-revision", eager: true, import: "default",
});

// Keep only data across server module reloads, never a stale compiler callback.
const registryKey = Symbol.for("aki.dev.content.v1");
const host = globalThis as typeof globalThis & {
    [registryKey]?: Map<string, ReturnType<typeof createDevState>>;
};
const registry = host[registryKey] ??= new Map();
const root = process.cwd();
const state = registry.get(root) ?? createDevState();
registry.set(root, state);

// Eager glob imports change together on HMR. Ordinary requests only read this snapshot.
export const index = syncDevIndex(state, postHeaders, pageHeaders,
    digest(JSON.stringify(compiler)), digest(JSON.stringify(schema)));
