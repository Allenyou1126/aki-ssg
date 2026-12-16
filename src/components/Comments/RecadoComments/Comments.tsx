/* eslint-disable @next/next/no-img-element */
"use client";

import { config } from "@/data/site-config";
import {
    createContext,
    useCallback,
    useContext,
    useMemo,
    useState,
} from "react";
import { usePathname } from "next/navigation";
import {
    type Comment,
    type CommentCount,
    type Page,
    type Thread,
    createClient,
} from "@allenyou/recado-sdk";
import { CommentsLoading } from "@/components/Comments/CommentsLoading";
import useSWR, { useSWRConfig } from "swr";
import { delay } from "@/utils/delay";
import { scrollIntoViewById } from "@/utils/scrollIntoView";
import { atomWithStorage } from "jotai/utils";
import { useAtom } from "jotai";
import * as stylex from "@stylexjs/stylex";
import { PageSwitcher } from "@/components/PageSwitcher";
import { themeTokens } from "@/styles/variables.stylex";
import { MarkdownContent } from "@/components/MarkdownContent";
import { render } from "./markdownRender";

type RecadoComment = Comment<"hast">;
type RecadoThread = Thread<"hast">;
const pageSize = 10;
const replyOptions = { limit: 5, sort: "newest" } as const;

const recadoClientContext = createContext<
    ReturnType<typeof createClient<"hast">> | undefined
>(undefined);

function useRecadoClient() {
    const ret = useContext(recadoClientContext);
    if (ret === undefined) {
        throw Error("Recado client not initialized!");
    }
    return ret;
}

const ridContext = createContext<string | undefined>(undefined);
const setRidContext = createContext((v: string | undefined) => {
    console.warn("setRidContext is not set: ", v);
});

const storageOptions = { getOnInit: true };
const nickStorage = atomWithStorage(
    "recado-nick",
    "",
    undefined,
    storageOptions,
);
const mailStorage = atomWithStorage(
    "recado-mail",
    "",
    undefined,
    storageOptions,
);
const urlStorage = atomWithStorage("recado-url", "", undefined, storageOptions);

const iconStyle = stylex.create({
    icon: {
        display: "inline-block",
        fill: "currentColor",
        height: "1em",
        width: "1em",
    },
});

function Reply() {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            {...stylex.props(iconStyle.icon)}
            viewBox="0 0 512 512">
            <path d="M205 34.8c11.5 5.1 19 16.6 19 29.2l0 64 112 0c97.2 0 176 78.8 176 176c0 113.3-81.5 163.9-100.2 174.1c-2.5 1.4-5.3 1.9-8.1 1.9c-10.9 0-19.7-8.9-19.7-19.7c0-7.5 4.3-14.4 9.8-19.5c9.4-8.8 22.2-26.4 22.2-56.7c0-53-43-96-96-96l-96 0 0 64c0 12.6-7.4 24.1-19 29.2s-25 3-34.4-5.4l-160-144C3.9 225.7 0 217.1 0 208s3.9-17.7 10.6-23.8l160-144c9.4-8.5 22.9-10.6 34.4-5.4z" />
        </svg>
    );
}

function Message() {
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            {...stylex.props(iconStyle.icon)}
            viewBox="0 0 512 512">
            <path d="M160 368c26.5 0 48 21.5 48 48l0 16 72.5-54.4c8.3-6.2 18.4-9.6 28.8-9.6L448 368c8.8 0 16-7.2 16-16l0-288c0-8.8-7.2-16-16-16L64 48c-8.8 0-16 7.2-16 16l0 288c0 8.8 7.2 16 16 16l96 0zm48 124l-.2 .2-5.1 3.8-17.1 12.8c-4.8 3.6-11.3 4.2-16.8 1.5s-8.8-8.2-8.8-14.3l0-21.3 0-6.4 0-.3 0-4 0-48-48 0-48 0c-35.3 0-64-28.7-64-64L0 64C0 28.7 28.7 0 64 0L448 0c35.3 0 64 28.7 64 64l0 288c0 35.3-28.7 64-64 64l-138.7 0L208 492z" />
        </svg>
    );
}

function RecadoCommentsDataProvider({
    children,
}: Readonly<{
    children: React.ReactNode;
}>) {
    const [rid, setRid] = useState<string | undefined>(undefined);

    const client = useMemo(() => {
        if (config.comment.type !== "recado") {
            return undefined;
        }
        return createClient({
            endpoint: config.comment.recado_api,
            siteId: config.comment.site_id,
            format: "hast",
            timeout: 10000,
        });
    }, []);

    return (
        <recadoClientContext.Provider value={client}>
            <ridContext.Provider value={rid}>
                <setRidContext.Provider value={setRid}>
                    {children}
                </setRidContext.Provider>
            </ridContext.Provider>
        </recadoClientContext.Provider>
    );
}

const mainStyle = stylex.create({
    container: {
        textAlign: "start",
        width: "100%",
    },
    error: {
        color: "rgb(239 68 68)",
        fontSize: "1.125rem",
        fontWeight: 700,
        lineHeight: "1.75rem",
    },
});

const RecadoErrorHandler = (props: { error: Error }) => {
    console.error(props.error.message);
    return <p {...stylex.props(mainStyle.error)}>加载评论内容失败。</p>;
};

export default function RecadoComments() {
    const pathname = usePathname();
    return (
        <RecadoCommentsDataProvider key={pathname}>
            <RecadoCommentsContent />
        </RecadoCommentsDataProvider>
    );
}

const inputAreaStyle = stylex.create({
    area: {
        backgroundColor: "var(--bg)",
        borderColor: "rgb(from var(--border) r g b / 10)",
        borderRadius: "0.5rem",
        borderStyle: "solid",
        borderWidth: "1.5px",
        display: "flex",
        flexWrap: "wrap",
        width: "100%",
    },
    main: {
        backgroundColor: "transparent",
        height: "7rem",
        marginBlock: "0.75rem",
        marginInline: "0.5rem",
        outlineStyle: "none",
        resize: "none",
        width: "100%",
    },
    bar: {
        alignItems: "center",
        display: "flex",
        justifyContent: "space-between",
        marginBlock: "0.75rem",
        marginInline: "0.5rem",
        overflow: "hidden",
        width: "100%",
    },
    button: {
        backgroundColor: themeTokens.primaryColor,
        borderRadius: "0.75rem",
        color: "rgb(255 255 255 / 1)",
        fontSize: "0.875rem",
        lineHeight: 1.75,
        opacity: {
            ":hover": 0.9,
        },
        paddingBlock: "0.25rem",
        paddingInline: "1rem",
    },
    part: {
        alignItems: "center",
        display: "flex",
        rowGap: "1rem",
        columnGap: "1rem",
    },
    text: {
        fontSize: "0.75rem",
        lineHeight: 1.75,
        opacity: 0.6,
    },
    metadata: {
        borderBottomColor: "rgb(from var(--border) r g b / 10)",
        borderBottomStyle: "solid",
        borderBottomWidth: "2px",
        display: "flex",
        overflow: "hidden",
        paddingBlock: "0",
        paddingInline: "0.25rem",
        width: "100%",
    },
    item: {
        alignItems: "center",
        display: "flex",
        flexGrow: "1",
        flexShrink: "1",
        flexBasis: "0%",
        fontSize: "0.75rem",
        lineHeight: 1.75,
    },
    label: {
        fontWeight: 300,
        padding: "0.5rem",
        verticalAlign: "baseline",
    },
    input: {
        backgroundColor: "transparent",
        borderStyle: "none",
        flexGrow: "1",
        flexShrink: "1",
        flexBasis: "0%",
        maxWidth: "100%",
        outlineStyle: "none",
        padding: "0.5rem",
        resize: "none",
        verticalAlign: "baseline",
        width: 0,
    },
    pointer: {
        cursor: "pointer",
    },
    unavailable: {
        filter: "brightness(0.75)",
    },
});

function RecadoCommentArea({
    onPublished,
}: {
    onPublished: (isReply: boolean) => void;
}) {
    const pathname = usePathname();
    const rid = useContext(ridContext);
    const setRid = useContext(setRidContext);
    const [nickStorageValue, setNickStorageValue] = useAtom(nickStorage);
    const [mailStorageValue, setMailStorageValue] = useAtom(mailStorage);
    const [urlStorageValue, setUrlStorageValue] = useAtom(urlStorage);
    const [nick, setNick] = useState(nickStorageValue);
    const [mail, setMail] = useState(mailStorageValue);
    const [url, setUrl] = useState(urlStorageValue);
    const [submitAvailable, setSubmitAvailable] = useState(true);
    const [content, setContent] = useState("");
    const client = useRecadoClient();
    const onSubmit = useCallback(async () => {
        if (!nick.trim()) {
            alert("请填写昵称！");
            return;
        }
        if (!mail.trim()) {
            alert("请填写邮箱！");
            return;
        }
        if (!content.trim()) {
            alert("请勿提交空白评论！");
            return;
        }
        setSubmitAvailable(false);
        let result;
        try {
            result = await client.comments.create({
                pageId: pathname,
                content,
                author: {
                    name: nick.trim(),
                    email: mail.trim(),
                    website: url.trim() || undefined,
                },
                replyToId: rid,
                url: `https://${config.blog.hostname}${pathname}`,
            });
        } catch {
            alert("评论失败，请稍后重试！");
            return;
        } finally {
            setSubmitAvailable(true);
        }
        setNickStorageValue(nick.trim());
        setMailStorageValue(mail.trim());
        setUrlStorageValue(url.trim());
        setRid(undefined);
        setContent("");
        if ("status" in result) {
            alert("评论已提交，等待审核。");
        } else {
            onPublished(rid !== undefined);
        }
    }, [
        client.comments,
        content,
        mail,
        nick,
        onPublished,
        pathname,
        rid,
        setMailStorageValue,
        setNickStorageValue,
        setRid,
        setUrlStorageValue,
        url,
    ]);
    return (
        <div id="comment-area" {...stylex.props(inputAreaStyle.area)}>
            <div {...stylex.props(inputAreaStyle.metadata)}>
                <div {...stylex.props(inputAreaStyle.item)}>
                    <label
                        htmlFor="recado-nick"
                        {...stylex.props(inputAreaStyle.label)}>
                        昵称*
                    </label>
                    <input
                        id="recado-nick"
                        {...stylex.props(inputAreaStyle.input)}
                        onChange={(e) => {
                            setNick(e.target.value);
                        }}
                        value={nick}
                        type="text"
                    />
                </div>
                <div {...stylex.props(inputAreaStyle.item)}>
                    <label
                        htmlFor="recado-mail"
                        {...stylex.props(inputAreaStyle.label)}>
                        邮箱*
                    </label>
                    <input
                        id="recado-mail"
                        {...stylex.props(inputAreaStyle.input)}
                        onChange={(e) => {
                            setMail(e.target.value);
                        }}
                        value={mail}
                        type="email"
                    />
                </div>
                <div {...stylex.props(inputAreaStyle.item)}>
                    <label
                        htmlFor="recado-url"
                        {...stylex.props(inputAreaStyle.label)}>
                        网站
                    </label>
                    <input
                        id="recado-url"
                        {...stylex.props(inputAreaStyle.input)}
                        onChange={(e) => {
                            setUrl(e.target.value);
                        }}
                        value={url}
                        type="url"
                    />
                </div>
            </div>
            <textarea
                {...stylex.props(inputAreaStyle.main)}
                aria-label="评论内容"
                disabled={!submitAvailable}
                onChange={(e) => {
                    setContent(e.target.value);
                }}
                value={content}
            />
            <div {...stylex.props(inputAreaStyle.bar)}>
                <div {...stylex.props(inputAreaStyle.part)}>
                    {rid && (
                        <button
                            {...stylex.props(
                                inputAreaStyle.text,
                                inputAreaStyle.pointer,
                            )}
                            title={`取消回复 #${rid}`}
                            onClick={() => {
                                setRid(undefined);
                            }}>
                            正在回复 #{rid.slice(-8)} · 取消
                        </button>
                    )}
                </div>
                <div {...stylex.props(inputAreaStyle.part)}>
                    <p {...stylex.props(inputAreaStyle.text)}>
                        {content.length.toString()} 字
                    </p>
                    <button
                        {...stylex.props(
                            inputAreaStyle.button,
                            !submitAvailable && inputAreaStyle.unavailable,
                        )}
                        disabled={!submitAvailable}
                        onClick={onSubmit}>
                        {submitAvailable ? "提交" : "提交中……"}
                    </button>
                </div>
            </div>
        </div>
    );
}

const cardStyle = stylex.create({
    container: {
        display: "flex",
        minWidth: 0,
        flexGrow: "1",
        flexShrink: "1",
        flexBasis: "0%",
        flexDirection: "column",
        rowGap: "0.25rem",
        columnGap: "0.25rem",
        paddingBottom: "0.5rem",
    },
    count: {
        fontSize: "1.25rem",
        fontWeight: 700,
        lineHeight: "1.75rem",
        marginBlock: "1rem",
        marginInline: "0",
    },
    card: {
        display: "flex",
        rowGap: "0.75rem",
        columnGap: "0.75rem",
        padding: "0.5rem",
        position: "relative",
    },
    meta: {
        lineHeight: 1.75,
        overflow: "hidden",
        position: "relative",
        width: "100%",
    },
    metaInner: {
        alignItems: "center",
        display: "flex",
        justifyContent: "space-between",
    },
    text: {
        display: "inline-block",
        fontSize: "0.75rem",
        lineHeight: "1rem",
        marginLeft: "0.5rem",
        opacity: 0.6,
    },
    nick: {
        display: "inline-block",
        fontSize: "0.875rem",
        fontWeight: 700,
        lineHeight: "1.25rem",
    },
    link: {
        color: themeTokens.primaryColor,
    },
    update: {
        color: {
            ":hover": themeTokens.primaryColor,
        },
        display: "inline-block",
        height: "1em",
        marginLeft: "auto",
        marginRight: "0.5rem",
        opacity: 0.8,
        transition: "color 0.5s ease",
        verticalAlign: "text-bottom",
        width: "1em",
    },
    selected: {
        color: themeTokens.primaryColor,
    },
    avatar: {
        aspectRatio: "1 / 1",
        backgroundColor: themeTokens.primaryColor,
        borderRadius: "9999px",
        width: {
            default: "2.75rem",
            "@media (min-width: 768px)": "4rem",
        },
    },
    more: {
        color: themeTokens.primaryColor,
        cursor: "pointer",
        fontSize: "0.875rem",
        padding: "0.5rem",
    },
    tag: {
        borderRadius: "0.375rem",
        display: "inline-block",
        fontSize: "0.75rem",
        lineHeight: "1rem",
        paddingBlock: "0.125rem",
        paddingInline: "0.25rem",
    },
    metaTag: {
        backgroundColor: "rgb(209 213 219 / 0.4)",
        marginRight: "0.5rem",
        opacity: 0.6,
    },
    ownerTag: {
        backgroundColor: `rgb(from ${themeTokens.primaryColor} r g b / 0.4)`,
        color: themeTokens.primaryColor,
        marginLeft: "0.5rem",
        opacity: 1,
    },
});

function UpdateButton({ comment }: { comment: RecadoComment }) {
    const rid = useContext(ridContext);
    const setRid = useContext(setRidContext);
    const onClick = useCallback(() => {
        if (rid !== comment.id) {
            setRid(comment.id);
            delay(10).then(() => {
                scrollIntoViewById("comment-area");
            });
            return;
        }
        setRid(undefined);
    }, [rid, comment.id, setRid]);
    return (
        <button
            {...stylex.props(
                cardStyle.update,
                rid === comment.id && cardStyle.selected,
            )}
            aria-label={`回复 ${comment.author.name}`}
            aria-pressed={rid === comment.id}
            onClick={onClick}>
            <Message />
        </button>
    );
}

function RecadoSubCards({ thread }: { thread: RecadoThread }) {
    const client = useRecadoClient();
    const [extra, setExtra] = useState<Page<RecadoComment>>();
    const [state, setState] = useState<"idle" | "loading" | "error">("idle");
    const cursor = extra ? extra.nextCursor : thread.replies?.nextCursor;
    const loadMore = useCallback(async () => {
        if (!cursor) return;
        setState("loading");
        try {
            const page = await client.comments.replies({
                id: thread.id,
                cursor,
                ...replyOptions,
            });
            setExtra({
                items: [...(extra?.items ?? []), ...page.items],
                nextCursor: page.nextCursor,
            });
            setState("idle");
        } catch {
            setState("error");
        }
    }, [client.comments, cursor, extra, thread.id]);
    const replies = [...(thread.replies?.items ?? []), ...(extra?.items ?? [])];
    return (
        <>
            {replies.map((reply) => (
                <RecadoCommentCard key={reply.id} comment={reply} />
            ))}
            {cursor && (
                <button
                    {...stylex.props(cardStyle.more)}
                    disabled={state === "loading"}
                    onClick={loadMore}>
                    {state === "error"
                        ? "加载回复失败，点击重试"
                        : state === "loading"
                          ? "加载中……"
                          : "加载更多回复"}
                </button>
            )}
        </>
    );
}

function RecadoCommentCard({
    comment,
    children,
}: {
    comment: RecadoThread;
    children?: React.ReactNode;
}) {
    if (comment.deleted) {
        return (
            <div {...stylex.props(cardStyle.container)}>
                <p {...stylex.props(cardStyle.text)}>该评论已删除</p>
                {children}
            </div>
        );
    }
    return (
        <div {...stylex.props(cardStyle.card)}>
            {comment.author.avatar && (
                <div>
                    <img
                        {...stylex.props(cardStyle.avatar)}
                        src={comment.author.avatar}
                        alt=""
                    />
                </div>
            )}
            <div {...stylex.props(cardStyle.container)}>
                <div {...stylex.props(cardStyle.meta)}>
                    <div {...stylex.props(cardStyle.metaInner)}>
                        <div>
                            {comment.author.website !== null &&
                            (comment.author.website.startsWith("http://") ||
                                comment.author.website.startsWith(
                                    "https://",
                                )) ? (
                                <a
                                    href={comment.author.website}
                                    {...stylex.props(
                                        cardStyle.nick,
                                        cardStyle.link,
                                    )}>
                                    {comment.author.name}
                                </a>
                            ) : (
                                <p {...stylex.props(cardStyle.nick)}>
                                    {comment.author.name}
                                </p>
                            )}
                            {comment.author.label !== null && (
                                <span
                                    {...stylex.props(
                                        cardStyle.tag,
                                        cardStyle.ownerTag,
                                    )}>
                                    {comment.author.label}
                                </span>
                            )}
                            <span {...stylex.props(cardStyle.text)}>
                                {new Date(
                                    comment.createdAt,
                                ).toLocaleDateString()}
                            </span>
                            <span
                                {...stylex.props(cardStyle.text)}
                                title={comment.id}>
                                #{comment.id.slice(-8)}
                            </span>
                            {(comment.replyToId ||
                                comment.replyToUnavailable) && (
                                <span
                                    {...stylex.props(cardStyle.text)}
                                    title={comment.replyToId ?? undefined}>
                                    <Reply />{" "}
                                    {comment.replyToUnavailable
                                        ? "原评论不可见"
                                        : `#${comment.replyToId?.slice(-8)}`}
                                </span>
                            )}
                        </div>
                        <UpdateButton comment={comment} />
                    </div>
                    {comment.device !== undefined && (
                        <>
                            {comment.device.browser && (
                                <span
                                    {...stylex.props(
                                        cardStyle.tag,
                                        cardStyle.metaTag,
                                    )}>
                                    {comment.device.browser.name}{" "}
                                    {comment.device.browser.version}
                                </span>
                            )}
                            {comment.device.os && (
                                <span
                                    {...stylex.props(
                                        cardStyle.tag,
                                        cardStyle.metaTag,
                                    )}>
                                    {comment.device.os.name}{" "}
                                    {comment.device.os.version}
                                </span>
                            )}
                        </>
                    )}
                </div>
                <MarkdownContent comment>
                    {render(comment.content)}
                </MarkdownContent>
                {children}
            </div>
        </div>
    );
}

function listKey(pathname: string, cursor?: string) {
    return ["recado-list", pathname, cursor] as const;
}

function RecadoCommentsContent() {
    const [cursors, setCursors] = useState<string[]>([]);
    const page = cursors.length + 1;
    const pathname = usePathname();
    const client = useRecadoClient();
    const { mutate } = useSWRConfig();
    const cursor = cursors.at(-1);
    const { data: count, mutate: refreshCount } = useSWR(
        ["recado-count", pathname],
        async () => {
            const { items } = await client.comments.count({
                pageIds: [pathname],
            });
            return items[0];
        },
    );
    const {
        data: comments,
        error,
        isLoading,
        mutate: refreshPage,
    } = useSWR(listKey(pathname, cursor), ([, pageId, cursor]) =>
        client.comments.list({
            pageId,
            cursor,
            limit: pageSize,
            sort: "newest",
            replies: replyOptions,
        }),
    );
    const onPublished = useCallback(
        (isReply: boolean) => {
            void refreshCount();
            if (isReply || page === 1) {
                void refreshPage();
            } else {
                // Invalidate the unmounted first page before SWR can reuse it.
                void mutate(listKey(pathname));
                setCursors([]);
            }
        },
        [mutate, page, pathname, refreshCount, refreshPage],
    );
    const changePage = useCallback(
        (target: number) => {
            if (target < page) {
                setCursors(cursors.slice(0, -1));
            } else if (comments?.nextCursor) {
                setCursors([...cursors, comments.nextCursor]);
            }
        },
        [comments, cursors, page],
    );
    return (
        <div {...stylex.props(mainStyle.container)}>
            <RecadoCommentArea onPublished={onPublished} />
            {error ? (
                <RecadoErrorHandler error={error} />
            ) : isLoading || !comments ? (
                <CommentsLoading />
            ) : (
                <RecadoCommentCards
                    comments={comments}
                    count={count}
                    page={page}
                    changePage={changePage}
                />
            )}
        </div>
    );
}

function RecadoCommentCards({
    comments,
    count,
    page,
    changePage,
}: {
    comments: Page<RecadoThread>;
    count?: CommentCount;
    page: number;
    changePage: (target: number) => void;
}) {
    const total = comments.nextCursor
        ? Math.max(page + 1, Math.ceil((count?.rootCount ?? 0) / pageSize))
        : page;
    return (
        <>
            <p {...stylex.props(cardStyle.count)}>
                {count?.totalCount
                    ? `${count.totalCount} 条评论`
                    : comments.items.length
                      ? "评论"
                      : "没有评论"}
            </p>
            <div>
                {comments.items.map((thread) => (
                    <RecadoCommentCard key={thread.id} comment={thread}>
                        <RecadoSubCards
                            key={thread.replies?.nextCursor}
                            thread={thread}
                        />
                    </RecadoCommentCard>
                ))}
            </div>
            <PageSwitcher
                total={total}
                current={page}
                navigation={{ type: "client", action: changePage }}
            />
        </>
    );
}
