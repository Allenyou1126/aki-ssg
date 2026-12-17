declare type PageMetadata = {
	slug: string;
	title: string;
	enable_comment: boolean;
	allow_index: boolean;
	navigation_title?: string;
	navigation_index: number;
	draft: boolean;
};
declare type PostMetadata = {
	id: number;
	title: string;
	description: string;
	created_at: Date;
	modified_at: Date;
	draft: boolean;
};
declare interface RenderableContent {
	toReactNode(): React.ReactNode;
	serialize(): string;
}
declare interface RenderablePostContent extends RenderableContent {
	toToc(): import("mdast").List | undefined;
	toRssFeed(): string;
}
declare type TocItem = {
	display: string;
	id: string;
	level: number;
	child: TocItem[];
	parent?: TocItem;
};
