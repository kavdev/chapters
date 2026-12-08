import { useMutation } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"

import { hasUnansweredReply, isWaitingToBeSent, noteSummary, type Note, type NoteReply } from "../../../shared/note"
import { queryClient, trpc } from "../../api"
import { Chevron } from "../../Chevron"
import { formatDate } from "../../format"
import { GitHubMarkdown } from "../../GitHubMarkdown"
import { ChatIcon } from "../../icons"

import { useCollapsed, useOpened } from "../useCollapsed"

import { Message } from "./Message"
import styles from "./Notes.module.css"
import { useNotesContext } from "./NotesContext"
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

/** A note's own words, the first message of its thread. */
export function NoteBody(props: { note: Note }) {
    return (
        <Message author="You" details={<span>{formatDate(props.note.createdAt)}</span>}>
            <GitHubMarkdown text={props.note.body} isTyped />
        </Message>
    )
}

/** One reply under a note: an agent's, or the reader's answer to it. */
export function Reply(props: { reply: NoteReply; isWaiting: boolean }) {
    const { reply } = props

    return (
        <Message
            author={reply.author === "agent" ? "Agent" : "You"}
            details={
                <>
                    <span>{formatDate(reply.createdAt)}</span>
                    {props.isWaiting && <span>not sent</span>}
                </>
            }
        >
            <GitHubMarkdown text={reply.body} isTyped={reply.author === "reader"} />
        </Message>
    )
}

/**
 * A note as it sits in the diff, with what was replied under it.
 *
 * - Not sent yet, it shows its words, with Edit and Delete.
 * - Sent, it is folded down to a line saying where it went, and can be unfolded or deleted.
 * - Once an agent has replied (`chapters note reply`), the reply is under it, the note is open again, and a box
 *   takes the reader's answer. That answer waits to be sent like a note does.
 */
export function NoteCard(props: NoteCardProps) {
    const { note } = props
    const context = useNotesContext()
    const [answer, setAnswer] = useState("")
    const [isCollapsed, toggleCollapsed] = useCollapsed(`note:${note.id}`)
    const isWaiting = isWaitingToBeSent(note)
    const hasReplies = note.replies.length > 0
    const deleteButton = (
        <DeleteNoteButton
            question={hasReplies ? "Delete this note and its replies?" : "Delete this note?"}
            onDelete={props.onDelete}
        />
    )

    // A sent note opens by itself when an agent has the last word, and stays as the reader leaves it otherwise.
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
                void queryClient.invalidateQueries(trpc.notes.list.queryFilter({ reviewId: context.reviewId }))
            },
        }),
    )

    const sentAt = note.sentAt
    const thread = (
        <>
            {note.body && <NoteBody note={note} />}
            {props.hasLostItsLines && note.lines && note.lines.text.trim() !== "" && (
                <pre className={styles.oldLines}>{note.lines.text}</pre>
            )}
            {note.replies.map((each, position) => (
                <Reply
                    key={position}
                    reply={each}
                    isWaiting={each.author === "reader" && (sentAt === null || each.createdAt > sentAt)}
                />
            ))}
            {hasReplies && (
                <ThreadInput
                    tone="note"
                    placeholder="Reply…"
                    value={answer}
                    onChange={setAnswer}
                    submitLabel="Save reply"
                    busyLabel="Saving…"
                    isBusy={reply.isPending}
                    error={reply.error ? `The reply was not saved. ${reply.error.message}` : null}
                    onSubmit={() => reply.mutate({ noteId: note.id, author: "reader", body: answer.trim() })}
                />
            )}
        </>
    )

    if (sentAt && !isWaiting) {
        const replies = hasReplies
            ? ` · ${note.replies.length} ${note.replies.length === 1 ? "reply" : "replies"}`
            : ""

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
                        ✓ Copied · {formatDate(sentAt)}
                        {replies}
                    </span>
                    <span className={styles.sentSummary}>{noteSummary(note)}</span>
                    <span className={styles.headingEnd}>{deleteButton}</span>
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
                {isCollapsed && <span className={styles.sentSummary}>{noteSummary(note)}</span>}
                {props.hasLostItsLines && (
                    <span className={styles.lost}>Its lines are not among the ones this diff shows</span>
                )}
                <span className={styles.headingEnd}>
                    {!hasReplies && (
                        <button type="button" className={styles.link} onClick={props.onEdit}>
                            Edit
                        </button>
                    )}
                    {deleteButton}
                </span>
            </div>
            {!isCollapsed && thread}
        </div>
    )
}
