import { useEffect, useRef, useState } from "react"

import { noteSummary, type Note } from "../../../shared/note"
import { Chevron } from "../../Chevron"
import { formatDate } from "../../format"
import { ChatIcon } from "../../icons"

import { useCollapsed, useOpened } from "../useCollapsed"

import styles from "./Notes.module.css"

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
function DeleteNoteButton(props: { question: string; onDelete: () => void }) {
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
                Delete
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
                Delete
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
function CollapseButton(props: { label: string; isCollapsed: boolean; onToggle: () => void }) {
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

/**
 * A note as it sits in the diff.
 *
 * - Not sent yet, it shows its words, with Edit and Delete.
 * - Sent, it is folded down to a line saying where it went, and can be unfolded or deleted.
 */
export function NoteCard(props: NoteCardProps) {
    const { note } = props
    const [isCollapsed, toggleCollapsed] = useCollapsed(`note:${note.id}`)
    const deleteButton = <DeleteNoteButton question="Delete this note?" onDelete={props.onDelete} />
    const [isOpen, setIsOpen] = useOpened(`note:${note.id}`)

    const sentAt = note.sentAt
    const thread = (
        <>
            {note.body && <div className={`${styles.body} ${styles.typed}`}>{note.body}</div>}
            {props.hasLostItsLines && note.lines && note.lines.text.trim() !== "" && (
                <pre className={styles.oldLines}>{note.lines.text}</pre>
            )}
        </>
    )

    if (sentAt) {
        return (
            <details
                className={`${styles.note} ${styles.sent}`}
                data-note-id={note.id}
                open={isOpen}
                onToggle={(event) => setIsOpen(event.currentTarget.open)}
            >
                <summary className={styles.heading}>
                    <ChatIcon />
                    <Chevron isOpen={isOpen} />
                    <span>✓ Copied · {formatDate(sentAt)}</span>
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
                <span>{describePlace(note)} · not sent</span>
                {isCollapsed && <span className={styles.sentSummary}>{noteSummary(note)}</span>}
                {props.hasLostItsLines && (
                    <span className={styles.lost}>Its lines are not among the ones this diff shows</span>
                )}
                <span className={styles.headingEnd}>
                    <button type="button" className={styles.link} onClick={props.onEdit}>
                        Edit
                    </button>
                    {deleteButton}
                </span>
            </div>
            {!isCollapsed && thread}
        </div>
    )
}
