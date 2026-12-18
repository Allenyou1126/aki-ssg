import { cache } from "react";
import { friend_link_list } from "@/data/friend-link";
import { config } from "@/data/site-config";
import { isProd } from "@/libs/state-management";
import { posts, pages } from "./content/collections";
import { loadIndex } from "./content/storage";
import { createRepository } from "./content/repository";
import type { DevCache } from "./content/dev-store";

function friendLinks(): FriendLink[] {
    if (!config.enhanced_markdown.shuffle_friend_links) return friend_link_list;
    return friend_link_list
        .map(value => ({ value, index: Math.floor(Math.random() * 1000000) % friend_link_list.length }))
        .sort((a, b) => a.index - b.index)
        .map(item => item.value);
}

async function currentIndex(root: string): Promise<Awaited<ReturnType<typeof loadIndex>> & { cache?: DevCache }> {
    if (process.env.NODE_ENV === "development") {
        const { index } = await import("./content/dev-index");
        return { ...index, links: friendLinks() };
    }
    return loadIndex(root, isProd, friendLinks);
}

export const initCMS = cache(async () => {
    const root = process.cwd();
    const index = await currentIndex(root);
    const loadPost = createRepository(root, isProd, posts, index.posts, posts.compile, index.cache);
    const loadPage = createRepository(root, isProd, pages, index.pages, pages.compile, index.cache);

    return {
        getFriendLinks: () => index.links,
        getPosts: index.posts.values,
        getPostId: index.posts.keys,
        getPost: (id: number) => index.posts.get(id)?.data,
        getPostsByPage: (page: number) => index.posts.slice((page - 1) * 10, page * 10),
        getPages: index.pages.values,
        getPageSlug: index.pages.keys,
        getPage: (slug: string) => index.pages.get(slug)?.data,
        // Feed generation should not displace the pages currently being previewed.
        getPostRss: async (id: number) => (await loadPost(id, false)).rssHtml,

        async getPostContent(id: number): Promise<RenderablePostContent> {
            const data = await loadPost(id);
            const { renderPost } = await import("./markdown-render");
            return renderPost(data);
        },
        async getPageContent(slug: string): Promise<RenderableContent> {
            const data = await loadPage(slug);
            const { renderPage } = await import("./markdown-render");
            return renderPage(data);
        },
    };
});
