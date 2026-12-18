import type { ZodType } from "zod";
import type { Root } from "hast";
import type { List } from "mdast";

export interface CompiledPage {
    hastTree: Root;
}

export interface CompiledPost extends CompiledPage {
    toc: List | null;
    rssHtml: string;
}

export type Artifact<M> = M extends PostMetadata ? CompiledPost : CompiledPage;

export interface Collection<M extends { draft: boolean }, K extends string | number> {
    name: "posts" | "pages";
    schema: ZodType<M>;
    key(data: M): K;
    compare?(a: M, b: M): number;
    compile(text: string): Promise<Artifact<M>>;
}

export interface Source {
    file: string; // relative to the collection's source directory
    digest: string; // full source except for the standalone header-only scanner
    artifact: string;
}

export interface Entry<M> {
    data: M;
    source: Source;
}
