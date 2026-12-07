import { useMutation } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"

import {
    canReopen,
    canResolve,
    hasUnansweredReply,
    isResolved,
    isWaitingToBeSent,
    noteSummary,
    pickedOption,
    threadState,
    wasDoneByClaude,
    type Note,
    type NoteReply,
} from "../../../shared/note"
import { queryClient, trpc } from "../../api"
import { Chevron } from "../../Chevron"
import { formatDate } from "../../format"
import { GitHubMarkdown } from "../../GitHubMarkdown"
import { ChatIcon } from "../../icons"

import { useCollapsed, useOpened } from "../useCollapsed"

import { ClaudeReply, ReplyControls } from "./ClaudeReply"
import styles from "./Notes.module.css"
import { useNotesContext } from "./NotesContext"
import { threadTag } from "./noteThreads"
import { ThreadInput } from "./ThreadInput"

type NoteCardProps = {
    note: Note
    /** True when the lines the note was written on are no longer in the diff. */
    hasLostItsLines?: boolean
    onEdit: () => void
    onDelete: () => void
}

/** Where a note is, in words, as its heading says it. */
export function describePlace(note: Pick<Note, "path" | "lines">): string {
    if (note.lines) {
        const { start, end, side } = note.lines
        const lines = start === end ? `line ${start}` : `lines ${start}–${end}`

        // The left column is the file before the commit: what the commit removes, and unchanged lines under the
        // numbers they had. A line of the right column, which is most of them, is said by its number alone.
        return side === "deletions" ? `${lines}, before` : lines
    }

    return note.path ? "the whole file" : "the commit"
}

/**
 * The Delete link of a note. A note is gone for good once deleted, so the first click only asks: the link turns
 * into the question with its two answers, in place. Escape, or leaving the question, keeps the note.
 */
export function DeleteNoteButton(props: {
    question: string
    /** What the link and the answer that deletes say. "Delete" unless given. */
    label?: string
    onDelete: () => void
}) {
    const label = props.label ?? "Delete"
    const [isAsking, setIsAsking] = useState(false)
    const keep = useRef<HTMLButtonElement>(null)

    // The question opens on the answer that loses nothing.
    useEffect(() => {
        if (isAsking) {
            keep.current?.focus()
        }
    }, [isAsking])

    if (!isAsking) {
        return (
            <button type="button" className={styles.link} onClick={() => setIsAsking(true)}>
                {label}
            </button>
        )
    }

    return (
        <span
            className={styles.confirm}
            role="group"
            aria-label={props.question}
            onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) {
                    setIsAsking(false)
                }
            }}
            onKeyDown={(event) => {
                if (event.key === "Escape") {
                    event.stopPropagation()
                    setIsAsking(false)
                }
            }}
        >
            {props.question}
            <button type="button" className={`${styles.link} ${styles.danger}`} onClick={props.onDelete}>
                {label}
            </button>
            <button type="button" className={styles.link} ref={keep} onClick={() => setIsAsking(false)}>
                Keep
            </button>
        </span>
    )
}

/**
 * The start of a card's first line: what the card is, with a mark that collapses the card to that line and opens
 * it again.
 */
export function CollapseButton(props: { label: string; isCollapsed: boolean; onToggle: () => void }) {
    return (
        <button
            type="button"
            className={styles.collapse}
            aria-expanded={!props.isCollapsed}
            title={props.isCollapsed ? "Show all of it" : "Collapse to this line"}
            onClick={props.onToggle}
        >
            <Chevron isOpen={!props.isCollapsed} />
            <span className={styles.kind}>{props.label}</span>
        </button>
    )
}

/** One reply of an agent's or the reader's. An agent writes Markdown; the reader's own words are shown as typed. */
function Reply(props: { reply: NoteReply; isWaiting: boolean }) {
    const { reply } = props

    return (
        <div className={styles.reply}>
            <div className={styles.replyHeading}>
                <span className={styles.kind}>{reply.author === "agent" ? "Agent" : "You"}</span>
                <span>{formatDate(reply.createdAt)}</span>
                {props.isWaiting && <span>not sent</span>}
            </div>
            {reply.author === "agent" ? (
                <div className={styles.replyBody}>
                    <GitHubMarkdown text={reply.body} />
                </div>
            ) : (
                <div className={`${styles.replyBody} ${styles.typed}`}>{reply.body}</div>
            )}
        </div>
    )
}

/**
 * Everything said under a note, oldest first, each reply drawn as whose it is. The option the reader picked
 * under a choice of Claude's is marked among the options of that choice, and is not drawn a second time as a
 * reply of its own. Where the reader resolved the thread, a line says so.
 */
export function ThreadReplies(props: {
    note: Note
    /** Asks for Claude's reply again when the last one did not come. Left out, a failure only says so. */
    onRetry?: () => void
    isRetrying?: boolean
}) {
    const { note } = props
    const sentAt = note.sentAt

    return (
        <>
            {note.replies.map((each, position) => {
                if (each.author === "claude") {
                    const isLast = position === note.replies.length - 1

                    return (
                        <ClaudeReply
                            // Replies are only ever added at the end or taken from it, so position tells them apart.
                            key={position}
                            note={note}
                            position={position}
                            onRetry={isLast ? props.onRetry : undefined}
                            isRetrying={props.isRetrying}
                        />
                    )
                }
                if (pickedOption(note.replies, position - 1) !== null) {
                    return null
                }
                if (each.resolved) {
                    return (
                        <p key={position} className={styles.resolution}>
                            ✓ Resolved · {formatDate(each.createdAt)}
                        </p>
                    )
                }

                return (
                    <Reply
                        key={position}
                        reply={each}
                        isWaiting={each.author === "reader" && (sentAt === null || each.createdAt > sentAt)}
                    />
                )
            })}
        </>
    )
}

/** The color of the tag in a note's heading: Claude's orange while it replies, blue for what waits on the reader. */
const TAG_TONES = { ask: styles.claudeTag ?? "", replied: styles.waitsTag ?? "", plain: "" }

/** Whether a reply is one of Claude's that never came, which leaves the note as if nothing was said under it. */
function isLostReply(reply: NoteReply): boolean {
    return reply.author === "claude" && reply.run?.status === "failed"
}

/**
 * A note as it sits in the diff, with what was replied under it.
 *
 * - Not sent yet, it shows its words, with Delete, and with Edit until something is said under it.
 * - Claude replies under it as soon as it is saved, unless that is switched off. While the reply is being
 *   written, a line says what Claude is doing. A reply that puts a choice shows the options to pick from, and
 *   the heading says the note waits on the reader.
 * - A box under the replies takes the reader's answer in words, which Claude replies to again. The answer, like
 *   an option picked, waits to be sent like a note does.
 * - Resolve, which is there once something was said under the note, settles its thread as decided: the note is
 *   folded down to a line saying so, and stays a note that waits to be sent. A reply under it opens the thread
 *   again, and so does Reopen. Resolve is not there while Claude is replying or a choice of Claude's is not
 *   made, since that leaves the thread open.
 * - Sent, the note is folded down to a line saying where it went, and can be unfolded or deleted.
 * - Once an agent has replied (`chapters note reply`), the reply is under it and the note is open again.
 */
export function NoteCard(props: NoteCardProps) {
    const { note } = props
    const context = useNotesContext()
    const [answer, setAnswer] = useState("")
    const [model, setModel] = useState(context.askModel)
    const [effort, setEffort] = useState(context.askEffort)
    const [isCollapsed, toggleCollapsed] = useCollapsed(`note:${note.id}`)
    const isWaiting = isWaitingToBeSent(note)
    const hasReplies = note.replies.length > 0
    const isReplying = threadState(note) === "replying"
    const isThreadResolved = isResolved(note)
    const tag = threadTag(note)
    const deleteButton = (
        <DeleteNoteButton
            question={hasReplies ? "Delete this note and its replies?" : "Delete this note?"}
            onDelete={props.onDelete}
        />
    )

    const refresh = () => queryClient.invalidateQueries(trpc.notes.list.queryFilter({ reviewId: context.reviewId }))
    // Asks Claude to reply under a note that has no reply of its yet, or again when the last one did not come.
    const askForReply = useMutation(trpc.notes.askForReply.mutationOptions({ onSuccess: refresh }))
    const askClaude = (): void => askForReply.mutate({ reviewId: context.reviewId, noteId: note.id, model, effort })
    // A resolved thread asks nothing more, of Claude either, until it is opened again.
    const askButton = !isThreadResolved && !note.replies.some((each) => each.author === "claude") && (
        <button
            type="button"
            className={styles.link}
            disabled={askForReply.isPending}
            title="Claude reads the code and replies under this note. It changes nothing."
            onClick={askClaude}
        >
            Ask Claude to reply
        </button>
    )

    // A sent note opens by itself when it waits on the reader, and stays as the reader leaves it otherwise.
    const isAnswered = hasUnansweredReply(note)
    const [isOpen, setIsOpen] = useOpened(`note:${note.id}`, isAnswered)
    useEffect(() => {
        if (isAnswered) {
            setIsOpen(true)
        }
    }, [isAnswered, note.replies.length])

    // A note brought into view, from the Notes dialog or while going through them, is shown in full.
    const isShown = context.shownNoteId === note.id
    useEffect(() => {
        if (isShown) {
            setIsOpen(true)
            if (isCollapsed) {
                toggleCollapsed()
            }
        }
    }, [isShown])

    const reply = useMutation(
        trpc.notes.reply.mutationOptions({
            onSuccess: () => {
                setAnswer("")
                void refresh()
            },
        }),
    )

    // Resolving folds the card to its first line, also when the reader had unfolded it as a sent note.
    const resolve = useMutation(
        trpc.notes.resolve.mutationOptions({
            onSuccess: () => {
                setIsOpen(false)

                return refresh()
            },
        }),
    )
    // Opened again, the thread is shown in full, also when the card was collapsed before it was resolved.
    const reopen = useMutation(
        trpc.notes.reopen.mutationOptions({
            onSuccess: () => {
                if (isCollapsed) {
                    toggleCollapsed()
                }

                return refresh()
            },
        }),
    )
    const resolveFailure = resolve.error ?? reopen.error
    const resolveButton = canResolve(note) && (
        <button
            type="button"
            className={styles.button}
            disabled={resolve.isPending}
            title="Settles this thread as decided and folds it to one line. A reply under it opens it again."
            onClick={() => resolve.mutate({ noteId: note.id })}
        >
            {resolve.isPending ? "Resolving…" : "Resolve"}
        </button>
    )
    const reopenButton = canReopen(note) && (
        <button
            type="button"
            className={styles.link}
            disabled={reopen.isPending}
            title="Takes the resolution back, so the thread is open again"
            onClick={() => reopen.mutate({ noteId: note.id })}
        >
            {reopen.isPending ? "Reopening…" : "Reopen"}
        </button>
    )

    const sentAt = note.sentAt
    const stateTag = tag && <span className={`${styles.stateTag} ${TAG_TONES[tag.tone]}`}>{tag.label}</span>
    const thread = (
        <>
            {note.body && <div className={`${styles.body} ${styles.typed}`}>{note.body}</div>}
            {props.hasLostItsLines && note.lines && note.lines.text.trim() !== "" && (
                <pre className={styles.oldLines}>{note.lines.text}</pre>
            )}
            <ThreadReplies note={note} onRetry={askClaude} isRetrying={askForReply.isPending} />
            {askForReply.error && (
                <p className={styles.error} role="alert">
                    Claude was not asked. {askForReply.error.message}
                </p>
            )}
            {resolveFailure && (
                <p className={styles.error} role="alert">
                    The thread was left as it was. {resolveFailure.message}
                </p>
            )}
            {hasReplies && (
                <ThreadInput
                    tone="note"
                    placeholder={
                        isReplying
                            ? "Claude is replying…"
                            : note.replies.at(-1)?.choice
                              ? "Or answer in your own words…"
                              : isThreadResolved
                                ? "Reply to open the thread again…"
                                : "Reply…"
                    }
                    value={answer}
                    onChange={setAnswer}
                    submitLabel={context.claudeReplies ? "Reply" : "Save reply"}
                    busyLabel="Saving…"
                    isBusy={reply.isPending}
                    isDisabled={isReplying}
                    leading={
                        <ReplyControls
                            model={model}
                            effort={effort}
                            onChange={(pickedModel, pickedEffort) => {
                                setModel(pickedModel)
                                setEffort(pickedEffort)
                            }}
                        />
                    }
                    error={reply.error ? `The reply was not saved. ${reply.error.message}` : null}
                    onSubmit={() =>
                        reply.mutate({
                            noteId: note.id,
                            author: "reader",
                            body: answer.trim(),
                            reviewId: context.reviewId,
                            claude: context.claudeReplies ? { model, effort } : null,
                        })
                    }
                />
            )}
        </>
    )

    const isSent = sentAt !== null && !isWaiting
    if (isSent || isThreadResolved) {
        const said = note.replies.filter((each) => !each.resolved).length
        const replies = said > 0 ? ` · ${said} ${said === 1 ? "reply" : "replies"}` : ""
        // A resolved thread that has yet to go anywhere says so, where a sent note says where it went.
        const standing = isSent
            ? `${wasDoneByClaude(note) ? "Done by Claude" : "Copied"} · ${formatDate(sentAt)}`
            : `Resolved · ${sentAt ? "reply not sent" : "not sent"}`

        return (
            <details
                className={`${styles.note} ${styles.sent} ${isAnswered ? styles.answered : ""}`}
                data-note-id={note.id}
                open={isOpen}
                onToggle={(event) => setIsOpen(event.currentTarget.open)}
            >
                <summary className={styles.heading}>
                    <ChatIcon />
                    <Chevron isOpen={isOpen} />
                    <span>
                        ✓ {standing}
                        {replies}
                    </span>
                    {stateTag}
                    <span className={styles.sentSummary}>{noteSummary(note)}</span>
                    <span className={styles.headingEnd}>
                        {askButton}
                        {resolveButton}
                        {reopenButton}
                        {deleteButton}
                    </span>
                </summary>
                {thread}
            </details>
        )
    }

    return (
        <div className={styles.note} data-note-id={note.id}>
            <div className={styles.heading}>
                <ChatIcon />
                <CollapseButton label="Note" isCollapsed={isCollapsed} onToggle={toggleCollapsed} />
                <span>
                    {describePlace(note)} · {sentAt ? "reply not sent" : "not sent"}
                </span>
                {stateTag}
                {isCollapsed && <span className={styles.sentSummary}>{noteSummary(note)}</span>}
                {props.hasLostItsLines && (
                    <span className={styles.lost}>Its lines are not among the ones this diff shows</span>
                )}
                <span className={styles.headingEnd}>
                    {askButton}
                    {/* A note's words are what the replies under it answer, so they stay once one is there. */}
                    {note.replies.every(isLostReply) && (
                        <button type="button" className={styles.link} onClick={props.onEdit}>
                            Edit
                        </button>
                    )}
                    {resolveButton}
                    {deleteButton}
                </span>
            </div>
            {!isCollapsed && thread}
        </div>
    )
}
