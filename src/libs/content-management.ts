import { cache } from "react";
import { friend_link_list } from "@/data/friend-link";
import { config } from "@/data/site-config";
import { isProd } from "@/libs/state-management";
import { posts, pages } from "./content/collections";
import { loadIndex } from "./content/storage";
import { createRepository } from "./content/repository";

function friendLinks(): FriendLink[] {
    if (!config.enhanced_markdown.shuffle_friend_links) return friend_link_list;
    return friend_link_list
        .map(value => ({ value, index: Math.floor(Math.random() * 1000000) % friend_link_list.length }))
        .sort((a, b) => a.index - b.index)
        .map(item => item.value);
}

export const initCMS = cache(async () => {
    const root = process.cwd();
    const index = await loadIndex(root, isProd, friendLinks);
    const loadPost = createRepository(root, isProd, posts, index.posts);
    const loadPage = createRepository(root, isProd, pages, index.pages);

    return {
        getFriendLinks: () => index.links,
        getPosts: index.posts.values,
        getPostId: index.posts.keys,
        getPost: (id: number) => index.posts.get(id)?.data,
        getPostsByPage: (page: number) => index.posts.slice((page - 1) * 10, page * 10),
        getPages: index.pages.values,
        getPageSlug: index.pages.keys,
        getPage: (slug: string) => index.pages.get(slug)?.data,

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
