import { cache } from "react";
import { friend_link_list } from "@/data/friend-link";
import { config } from "@/data/site-config";
import { isProd } from "@/libs/state-management";
import { posts, pages } from "./content/collections";
import { loadIndex } from "./content/storage";
import { getProductionIndex } from "./content/production-index";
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
    if (isProd) return getProductionIndex(root, friendLinks);
    return loadIndex(root, false, friendLinks);
}

// The production snapshot outlives this render. Copy only the requested rows;
// even a frozen Date can still be changed through its setter methods.
function copyPost(post: PostMetadata): PostMetadata {
    return {
        ...post,
        created_at: new Date(post.created_at),
        modified_at: new Date(post.modified_at),
    };
}

export const initCMS = cache(async () => {
    const root = process.cwd();
    const index = await currentIndex(root);
    const loadPost = createRepository(root, isProd, posts, index.posts, posts.compile, index.cache);
    const loadPage = createRepository(root, isProd, pages, index.pages, pages.compile, index.cache);

    return {
        getFriendLinks: () => isProd ? index.links.map(link => ({ ...link })) : index.links,
        getPosts: () => {
            const rows = index.posts.values();
            return isProd ? rows.map(copyPost) : rows;
        },
        getPostId: index.posts.keys,
        getPost: (id: number) => {
            const post = index.posts.get(id)?.data;
            return isProd && post ? copyPost(post) : post;
        },
        getPostsByPage: (page: number) => {
            const rows = index.posts.slice((page - 1) * 10, page * 10);
            return isProd ? rows.map(copyPost) : rows;
        },
        getPages: () => {
            const rows = index.pages.values();
            return isProd ? rows.map(page => ({ ...page })) : rows;
        },
        getPageSlug: index.pages.keys,
        getPage: (slug: string) => {
            const page = index.pages.get(slug)?.data;
            return isProd && page ? { ...page } : page;
        },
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
