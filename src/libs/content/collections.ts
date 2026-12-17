import { pageSchema, postSchema } from "./schemas";
import type { Collection } from "./types";

export const posts: Collection<PostMetadata, number> = {
    name: "posts",
    schema: postSchema,
    key: (data) => data.id,
    compare: (a, b) => b.id - a.id,
    compile: async text => (await import("./compiler")).compiler.compilePost(text),
};

export const pages: Collection<PageMetadata, string> = {
    name: "pages",
    schema: pageSchema,
    key: (data) => data.slug,
    compile: async text => (await import("./compiler")).compiler.compilePage(text),
};
