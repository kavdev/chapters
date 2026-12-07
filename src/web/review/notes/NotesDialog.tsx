import { useMutation } from "@tanstack/react-query"
import { useEffect, useRef, useState } from "react"

import {
    composeNotesMessage,
    isWaitingToBeSent,
    noteLocation,
    noteSummary,
    wasDoneByClaude,
    type MessageChapter,
    type Note,
} from "../../../shared/note"
import { queryClient, trpc } from "../../api"
import { copyText } from "../../copyText"
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "../../Dialog"
import { count, formatDate } from "../../format"
import { GitHubMarkdown } from "../../GitHubMarkdown"
import { CopyIcon, SparkIcon } from "../../icons"
import { Keys } from "../../Keys"
import { useCollapsed } from "../useCollapsed"

import { ThreadReplies } from "./NoteCard"
import noteStyles from "./Notes.module.css"
import styles from "./NotesDialog.module.css"
import { isReadyToSend, threadTag } from "./noteThreads"

type NotesDialogProps = {
    reviewId: string
    reviewTitle: string
    chapters: readonly MessageChapter[]
    /** The review's notes, in the order they sit in it. */
    notes: readonly Note[]
    /** Closes the dialog and brings a note into view where it sits in the diff, as the one being gone through. */
    onShowNote: (note: Note) => void
    /** Closes the dialog to go through the notes one by one from the first. */
    onGoThrough: () => void
    onClose: () => void
}

/** What a row shows when it is unfolded: the code the note is on and everything said in it, as its card has it. */
function NoteThread(props: { note: Note }) {
    const { note } = props

    return (
        <div className={styles.thread}>
            {note.lines && note.lines.text.trim() !== "" && (
                <pre className={noteStyles.oldLines}>{note.lines.text}</pre>
            )}
            {note.kind === "ask" ? (
                note.exchanges.map((exchange, position) => (
                    <div key={position} className={noteStyles.exchange}>
                        <p className={noteStyles.question}>{exchange.question}</p>
                        {exchange.answer && (
                            <div className={noteStyles.answer}>
                                <GitHubMarkdown text={exchange.answer} />
                            </div>
                        )}
                    </div>
                ))
            ) : (
                <>
                    {note.body && <div className={`${noteStyles.body} ${noteStyles.typed}`}>{note.body}</div>}
                    <ThreadReplies note={note} />
                </>
            )}
        </div>
    )
}

/** What is ticked, in words: "2 notes", "1 ask", "2 notes and 1 ask". */
function describeTicked(notes: readonly Note[]): string {
    const asks = notes.filter((note) => note.kind === "ask").length
    const own = notes.length - asks

    return [
        ...(own > 0 || asks === 0 ? [count(own, "note", "notes")] : []),
        ...(asks > 0 ? [count(asks, "ask", "asks")] : []),
    ].join(" and ")
}

/** The color of a row's tag: Claude's orange while it replies, blue for a note that waits on the reader. */
const TAG_TONES = { ask: styles.claude ?? "", replied: styles.replied ?? "", plain: "" }

/** How long the button says "Copied" after a copy. */
const SAY_COPIED_FOR_MILLISECONDS = 2400

/**
 * Every note and question of the review, under its chapter, to copy for an agent or to delete.
 *
 * - The notes that wait to be sent start ticked, except one Claude is still replying under and one with a choice
 *   the reader has yet to make, which would reach the agent undecided. A question to Claude starts unticked,
 *   since it is usually answered already, and is marked in Claude's orange so it is not taken for a note.
 * - The button copies the ticked ones as one message, to paste into an agent's thread.
 * - The ticked ones can be deleted, after one question.
 * - Each row unfolds to the code it is on and everything said in it, so the notes can be read here. Fold all
 *   folds them to one line each, until the page is reloaded.
 * - A row's place (its file and line) is a link that leaves the dialog for the note in the diff, and goes through
 *   the notes from there. "Go through" does the same from the first note.
 */
export function NotesDialog(props: NotesDialogProps) {
    const { notes, chapters } = props
    const dialog = useRef<HTMLDialogElement>(null)
    const [isFolded, toggleFolded] = useCollapsed("notesDialog")
    const [chosen, setChosen] = useState<ReadonlySet<string>>(
        () => new Set(notes.filter(isReadyToSend).map((note) => note.id)),
    )
    /** What the last press of the button did, said beside it for a moment. */
    const [outcome, setOutcome] = useState<string | null>(null)
    const [isConfirmingDelete, setIsConfirmingDelete] = useState(false)
    const primary = useRef<HTMLButtonElement>(null)

    useEffect(() => {
        if (outcome === null) {
            return
        }

        const timer = window.setTimeout(() => setOutcome(null), SAY_COPIED_FOR_MILLISECONDS)

        return () => window.clearTimeout(timer)
    }, [outcome])

    const refresh = () => queryClient.invalidateQueries(trpc.notes.list.queryFilter({ reviewId: props.reviewId }))
    const markSent = useMutation(trpc.notes.markSent.mutationOptions({ onSuccess: refresh }))
    const remove = useMutation(
        trpc.notes.remove.mutationOptions({
            onSuccess: () => {
                setIsConfirmingDelete(false)
                void refresh()
            },
        }),
    )

    const selected = notes.filter((note) => chosen.has(note.id))
    const message = composeNotesMessage(props.reviewTitle, chapters, selected)
    const canSend = selected.length > 0

    function toggle(noteId: string): void {
        setIsConfirmingDelete(false)
        setChosen((current) => {
            const next = new Set(current)
            if (!next.delete(noteId)) {
                next.add(noteId)
            }

            return next
        })
    }

    function tickOnly(ticked: readonly Note[]): void {
        setIsConfirmingDelete(false)
        setChosen(new Set(ticked.map((note) => note.id)))
    }

    /** Copies the ticked notes as one message, and records that they went. */
    function copy(): void {
        if (canSend && copyText(message)) {
            markSent.mutate({ noteIds: selected.map((note) => note.id) })
            setOutcome("Copied")
        }
    }

    return (
        <Dialog
            ref={dialog}
            className={styles.dialog}
            startsOn={primary}
            onClose={props.onClose}
            onKeyDown={(event) => {
                // Ctrl+Enter copies from anywhere in the dialog, a checkbox included.
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault()
                    copy()
                }
            }}
        >
            <DialogHeader className={styles.header}>
                <DialogTitle>Notes</DialogTitle>
                {notes.length > 0 && (
                    <span className={styles.headerActions}>
                        <button type="button" className={styles.button} onClick={toggleFolded}>
                            {isFolded ? "Unfold all" : "Fold all"}
                        </button>
                        <button
                            type="button"
                            className={styles.button}
                            title="Shows the notes in the diff one by one, from the first, with a bar to step through them."
                            onClick={() => {
                                dialog.current?.close()
                                props.onGoThrough()
                            }}
                        >
                            Go through {notes.length} › <Keys>⇧T</Keys>
                        </button>
                    </span>
                )}
            </DialogHeader>

            <div className={styles.list}>
                {notes.length === 0 && (
                    <p className={styles.empty}>
                        No notes yet. Point at a line of a diff and press the +, or press <kbd>M</kbd> for a note on
                        the current file. With Ctrl held, the + asks Claude instead.
                    </p>
                )}
                {chapters.map((chapter) => {
                    const ofChapter = notes.filter((note) => note.commit.changeKey === chapter.changeKey)
                    if (ofChapter.length === 0) {
                        return null
                    }

                    return (
                        <section key={chapter.changeKey}>
                            <h3 className={styles.chapter}>
                                {chapter.number} · {chapter.subject}
                            </h3>
                            {ofChapter.map((note) => {
                                const isAsk = note.kind === "ask"
                                const answers = note.exchanges.filter((exchange) => exchange.status === "ready").length
                                const isSent = note.sentAt !== null && !isWaitingToBeSent(note)
                                const tag = threadTag(note)

                                return (
                                    <div
                                        key={note.id}
                                        className={`${styles.row} ${isAsk ? styles.ask : ""} ${chosen.has(note.id) ? styles.chosen : ""}`}
                                    >
                                        <label className={styles.rowHead}>
                                            <input
                                                type="checkbox"
                                                checked={chosen.has(note.id)}
                                                onChange={() => toggle(note.id)}
                                            />
                                            {isAsk && (
                                                <span className={styles.askMark}>
                                                    <SparkIcon /> Ask
                                                </span>
                                            )}
                                            <button
                                                type="button"
                                                className={styles.location}
                                                title={
                                                    isAsk
                                                        ? "Show this question in the diff"
                                                        : "Show this note in the diff"
                                                }
                                                onClick={() => {
                                                    dialog.current?.close()
                                                    props.onShowNote(note)
                                                }}
                                            >
                                                {noteLocation(note) ?? "commit"}
                                                {note.lines?.side === "deletions" ? ", before" : ""}
                                            </button>
                                            {/* Unfolded, the words are in full under the row. */}
                                            <span className={styles.summary}>{isFolded ? noteSummary(note) : ""}</span>
                                            {isAsk && (
                                                <span className={styles.tag}>
                                                    {count(answers, "answer", "answers")}
                                                </span>
                                            )}
                                            {tag && (
                                                <span className={`${styles.tag} ${TAG_TONES[tag.tone]}`}>
                                                    {tag.label}
                                                </span>
                                            )}
                                            {isSent && note.sentAt && (
                                                <span className={styles.tag} title={formatDate(note.sentAt)}>
                                                    {wasDoneByClaude(note) ? "done by Claude" : "copied"}
                                                </span>
                                            )}
                                        </label>
                                        {!isFolded && <NoteThread note={note} />}
                                    </div>
                                )
                            })}
                        </section>
                    )
                })}
            </div>

            <DialogFooter className={styles.footer}>
                {notes.length > 0 && (
                    <span className={styles.ticks} role="group" aria-label="Tick">
                        <button type="button" onClick={() => tickOnly(notes)}>
                            All
                        </button>
                        <button type="button" onClick={() => tickOnly([])}>
                            None
                        </button>
                    </span>
                )}
                {isConfirmingDelete && canSend ? (
                    <span className={styles.confirm} role="group" aria-label="Delete the ticked ones?">
                        Delete {describeTicked(selected)}?
                        <button
                            type="button"
                            className={`${styles.link} ${styles.danger}`}
                            disabled={remove.isPending}
                            onClick={() => remove.mutate({ noteIds: selected.map((note) => note.id) })}
                        >
                            Delete
                        </button>
                        <button type="button" className={styles.link} onClick={() => setIsConfirmingDelete(false)}>
                            Keep
                        </button>
                    </span>
                ) : (
                    canSend && (
                        <button
                            type="button"
                            className={`${styles.link} ${styles.danger}`}
                            onClick={() => setIsConfirmingDelete(true)}
                        >
                            Delete {selected.length} ticked…
                        </button>
                    )
                )}
                {remove.error && <span className={styles.failure}>Not deleted. {remove.error.message}</span>}
                <span className={styles.spacer} />
                <span className={styles.hint} role="status">
                    {outcome}
                </span>
                <button
                    ref={primary}
                    type="button"
                    className={`${styles.button} ${styles.primary} ${canSend ? "" : styles.disabled}`}
                    aria-disabled={!canSend}
                    title={canSend ? "Copies the ticked ones as one message for an agent." : "Tick at least one."}
                    onClick={copy}
                >
                    <CopyIcon /> Copy {describeTicked(selected)} <Keys>Ctrl ↵</Keys>
                </button>
            </DialogFooter>
        </Dialog>
    )
}
