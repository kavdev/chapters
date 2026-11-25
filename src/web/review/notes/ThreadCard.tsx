import { useMutation } from "@tanstack/react-query"
import { useState } from "react"

import { threadSummary, type ReviewThread } from "../../../shared/reviewThread"
import { queryClient, trpc } from "../../api"
import { Chevron } from "../../Chevron"
import { count, formatDate, formatDay } from "../../format"
import { GitHubMarkdown } from "../../GitHubMarkdown"
import { GitHubIcon } from "../../icons"
import { useCollapsed, useOpened } from "../useCollapsed"

import { CollapseButton } from "./NoteCard"
import { PendingReviewNotice } from "./NoteComposer"
import styles from "./Notes.module.css"
import { useNotesContext } from "./NotesContext"
import { withSuggestions } from "./suggestions"
import { ThreadInput } from "./ThreadInput"

/** Lines of a file's diff in words, as the heading of a thread on them says it. */
export function describeLines(lines: { side: "additions" | "deletions"; start: number; end: number }): string {
    const range = lines.start === lines.end ? `line ${lines.end}` : `lines ${lines.start}–${lines.end}`

    // The left column is the file before the commit. The right one, where most threads are, needs no word.
    return lines.side === "deletions" ? `${range}, before` : range
}

/** Where a thread is, in words, as its heading says it. */
function describePlace(thread: ReviewThread): string {
    const lines = thread.place?.lines
    if (!lines) {
        return thread.code ? "its lines are no longer in this pull request" : "the whole file"
    }

    return describeLines(lines)
}

/**
 * A review thread from GitHub, where it sits in the diff. It is set apart from the reader's own notes by its
 * color and GitHub's mark, because what is done with it here is done on GitHub, as the reader, where everyone on
 * the pull request sees it: the box at its foot posts a reply, and Resolve and Reopen do what they say there.
 *
 * A resolved thread is folded to one line. One whose lines are in no chapter any more shows the code it was on.
 *
 * A reply is not waited for: it is drawn under the thread the moment it is sent, marked as on its way, and the box
 * is empty again. If GitHub refuses it, the words go back into the box.
 */
export function ThreadCard(props: { thread: ReviewThread }) {
    const { thread } = props
    const context = useNotesContext()
    const [reply, setReply] = useState("")
    const [isCollapsed, toggleCollapsed] = useCollapsed(`thread:${thread.id}`)
    const [isOpen, setIsOpen] = useOpened(`thread:${thread.id}`)

    const refresh = () => queryClient.invalidateQueries(trpc.threads.list.queryFilter({ reviewId: context.reviewId }))
    /** The reply on its way to GitHub, until the thread has been read again with it in. */
    const [sending, setSending] = useState<{ body: string; createdAt: string } | null>(null)
    const send = useMutation(trpc.threads.reply.mutationOptions())

    function sendReply(): void {
        const body = reply.trim()
        setSending({ body, createdAt: new Date().toISOString() })
        setReply("")
        send.mutateAsync({ reviewId: context.reviewId, threadId: thread.id, body }).then(
            async () => {
                await refresh()
                setSending(null)
            },
            () => {
                setSending(null)
                // What was typed since comes after the words that did not go.
                setReply((typed) => (typed.trim() === "" ? body : `${body}\n\n${typed}`))
            },
        )
    }
    const setResolved = useMutation(trpc.threads.setResolved.mutationOptions({ onSuccess: refresh }))
    const failure = send.error ?? setResolved.error

    const comments = (
        <>
            {!thread.place?.lines && thread.code && <pre className={styles.oldLines}>{thread.code}</pre>}
            {thread.comments.map((comment) => (
                <div key={comment.id} className={styles.exchange}>
                    <div className={styles.commentHeading}>
                        <span className={styles.kind}>{comment.author}</span>
                        <span title={formatDate(comment.createdAt)}>{formatDay(comment.createdAt)}</span>
                        {comment.isPending && (
                            <span title="Part of a review you started on GitHub and have not submitted. Only you see it.">
                                pending
                            </span>
                        )}
                    </div>
                    <div className={styles.answer}>
                        <GitHubMarkdown text={withSuggestions(comment.body, thread.code)} />
                    </div>
                </div>
            ))}
            {sending && (
                <div className={`${styles.exchange} ${styles.onItsWay}`}>
                    <div className={styles.commentHeading}>
                        <span className={styles.kind}>{context.viewer ?? "You"}</span>
                        <span>{formatDay(sending.createdAt)}</span>
                        <span>posting…</span>
                    </div>
                    <div className={styles.answer}>
                        <GitHubMarkdown text={withSuggestions(sending.body, thread.code)} />
                    </div>
                </div>
            )}
            {thread.canReply && context.pendingReviewUrl && (
                <PendingReviewNotice url={context.pendingReviewUrl} isShort />
            )}
            {thread.canReply && !context.pendingReviewUrl && (
                <ThreadInput
                    tone="github"
                    placeholder="Reply on GitHub…"
                    value={reply}
                    onChange={setReply}
                    submitLabel="Reply on GitHub"
                    busyLabel="Posting…"
                    isBusy={sending !== null}
                    onSubmit={sendReply}
                />
            )}
            {failure && (
                <p className={styles.error} role="alert">
                    GitHub did not take it. {failure.message}
                </p>
            )}
        </>
    )
    const openOnGitHub = (
        <a className={styles.link} href={thread.url} target="_blank" rel="noreferrer">
            Open on GitHub
        </a>
    )

    if (thread.isResolved) {
        return (
            <details
                className={`${styles.note} ${styles.thread} ${styles.sent}`}
                data-note-id={thread.id}
                open={isOpen}
                onToggle={(event) => setIsOpen(event.currentTarget.open)}
            >
                <summary className={styles.heading}>
                    <GitHubIcon />
                    <Chevron isOpen={isOpen} />
                    <span>
                        ✓ Resolved{thread.resolvedBy ? ` by ${thread.resolvedBy}` : ""} ·{" "}
                        {count(thread.comments.length, "comment", "comments")}
                    </span>
                    <span className={styles.sentSummary}>{threadSummary(thread)}</span>
                    <span className={styles.headingEnd}>
                        {openOnGitHub}
                        {thread.canReopen && (
                            <button
                                type="button"
                                className={styles.link}
                                disabled={setResolved.isPending}
                                title="Reopens this thread on GitHub"
                                onClick={() =>
                                    setResolved.mutate({
                                        reviewId: context.reviewId,
                                        threadId: thread.id,
                                        isResolved: false,
                                    })
                                }
                            >
                                {setResolved.isPending ? "Reopening…" : "Reopen"}
                            </button>
                        )}
                    </span>
                </summary>
                {comments}
            </details>
        )
    }

    return (
        <div className={`${styles.note} ${styles.thread}`} data-note-id={thread.id}>
            <div className={styles.heading}>
                <GitHubIcon />
                <CollapseButton label="Thread" isCollapsed={isCollapsed} onToggle={toggleCollapsed} />
                <span>
                    {describePlace(thread)} · {count(thread.comments.length, "comment", "comments")}
                </span>
                {thread.isOutdated && (
                    <span className={styles.outdated} title="GitHub no longer finds these lines in the pull request.">
                        outdated
                    </span>
                )}
                {isCollapsed && <span className={styles.sentSummary}>{threadSummary(thread)}</span>}
                <span className={styles.headingEnd}>
                    {openOnGitHub}
                    {thread.canResolve && (
                        <button
                            type="button"
                            className={styles.button}
                            disabled={setResolved.isPending}
                            title="Resolves this thread on GitHub"
                            onClick={() =>
                                setResolved.mutate({
                                    reviewId: context.reviewId,
                                    threadId: thread.id,
                                    isResolved: true,
                                })
                            }
                        >
                            {setResolved.isPending ? "Resolving…" : "Resolve"}
                        </button>
                    )}
                </span>
            </div>
            {!isCollapsed && comments}
        </div>
    )
}
