import * as z from "zod";

const date = z.union([
    z.date("Date must be a date string or date object"),
    z.string("Date must be a date string or date object")
        .refine((val) => !isNaN(Date.parse(val)), { message: "Invalid date string" })
        .transform((val) => new Date(val)),
]);

const common = {
    title: z.string("Require title").min(1, "Title cannot be empty"),
    draft: z.boolean("draft must be a boolean").default(false),
};

export const postSchema = z.object({
    ...common,
    id: z.number("id must be a number").int("id must be an integer").nonnegative("id cannot be negative"),
    description: z.string("Description must be a string").default("暂无描述"),
    created_at: date.optional(),
    modified_at: date.optional(),
}).refine(({ created_at, modified_at }) => !created_at || !modified_at || modified_at >= created_at,
    "modified_at must be greater than or equal to created_at")
    .refine(({ created_at, modified_at }) => created_at || modified_at,
        "Either created_at or modified_at must be provided")
    .transform((post) => ({
        ...post,
        created_at: post.created_at ?? post.modified_at!,
        modified_at: post.modified_at ?? post.created_at!,
    }));

export const pageSchema = z.object({
    ...common,
    slug: z.string("Require slug").min(1, "Slug cannot be empty"),
    enable_comment: z.boolean("enable_comment must be a boolean").default(false),
    allow_index: z.boolean("allow_index must be a boolean").default(false),
    navigation_title: z.string("Navigation title must be a string").min(1, "Navigation title cannot be empty").optional(),
    navigation_index: z.number("Navigation index must be a number").int("Navigation index must be an integer").nonnegative("Navigation index cannot be negative").default(0),
});
