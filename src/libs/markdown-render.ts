import { toJsxRuntime } from "hast-util-to-jsx-runtime";
import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import { html_components } from "@/libs/markdown-components";
import { extended_components } from "@/libs/markdown-extension/extended-markdown-components";
import Image from "@/components/PostComponents/Image/Image";
import { ShikiSpan } from "@/components/PostComponents/ShikiSpan";
import type { CompiledPage, CompiledPost } from "./content/types";

const components = {
    img: Image,
    "shiki-span": ShikiSpan,
    ...html_components,
    ...extended_components,
};

export function renderPage(data: CompiledPage): RenderableContent {
    return {
        serialize: () => JSON.stringify(data),
        toReactNode: () => toJsxRuntime(data.hastTree, {
            Fragment, components, ignoreInvalidStyle: true, jsx, jsxs,
        }),
    };
}

export function renderPost(data: CompiledPost): RenderablePostContent {
    return {
        ...renderPage(data),
        toToc: () => data.toc ?? undefined,
        toRssFeed: () => data.rssHtml,
    };
}
