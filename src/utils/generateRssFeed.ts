import { config } from "@/data/site-config";
import { initCMS } from "@/libs/content-management";
import RSS from "rss";
import fs from "fs";
import path from "path";

export async function generateRssFeed() {
	const feed = new RSS({
		title: config.blog.title,
		description: config.blog.description,
		site_url: `https://${config.blog.hostname}/`,
		feed_url: `https://${config.blog.hostname}/feed/`,
		language: "zh-CN",
		custom_elements:
			config.follow === undefined
				? undefined
				: [
						{
							follow_challenge: [
								{ feedId: config.follow.feed_id },
								{ userId: config.follow.user_id },
							],
						},
					],
		generator: "Aki-SSG",
	});
	const cms = await initCMS();
	for (const post of cms.getPosts()) {
		const content = await cms.getPostContent(post.id);
		feed.item({
			title: post.title,
			description: content.toRssFeed(),
			url: `https://${config.blog.hostname}/post/${post.id}`,
			date: post.modified_at,
		});
	}
	await fs.promises.writeFile(
		path.join(process.cwd(), "public", "feed.xml"),
		feed.xml(),
		{
			flag: "w",
		},
	);
}
