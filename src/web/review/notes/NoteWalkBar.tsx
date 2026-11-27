import { hasUnansweredReply, isWaitingToBeSent, noteLocation, type Note } from "../../../shared/note"
import { ChevronDownIcon, ChevronUpIcon, CloseIcon } from "../../icons"
import { Keys } from "../../Keys"

import { DeleteNoteButton } from "./NoteCard"
import styles from "./NoteWalkBar.module.css"

/** The note being gone through, and where it is among them all. */
export type NoteWalk = {
    note: Note
    /** Its place in the order of the review, from 1. */
    position: number
    total: number
    /** The number of the chapter it is in. */
    chapterNumber: number
}

/** Going through the notes one by one, as the review screen hands it to the pane. */
export type NoteWalkControls = {
    /** The note in view, or null while the reader is not going through the notes. */
    walk: NoteWalk | null
    /** Starts at the review's first note, or brings the note in view back while going through them already. */
    onStart: () => void
    /** Brings the next (1) or previous (-1) note into view. */
    onStep: (step: 1 | -1) => void
    /** Brings the note into view again, after the reader has scrolled away from it. */
    onShowAgain: () => void
    /** Deletes the note in view. The one after it takes its place. */
    onDelete: () => void
    onStop: () => void
}

type NoteWalkBarProps = Omit<NoteWalkControls, "walk" | "onStart"> & { walk: NoteWalk }

/** Where a note stands, as a word or two: the same words the Notes dialog tags its rows with. */
function describeState(note: Note): { label: string; tone: "ask" | "replied" | "plain" } {
    if (note.kind === "ask") {
        return { label: "Ask", tone: "ask" }
    }
    if (hasUnansweredReply(note)) {
        return { label: "agent replied", tone: "replied" }
    }
    if (isWaitingToBeSent(note)) {
        return { label: note.sentAt ? "reply not sent" : "not sent", tone: "plain" }
    }

    return { label: "copied", tone: "plain" }
}

/** `DialogContent.tsx:22`: the file's name without its folders, for a bar with little room. */
function shortPlace(note: Note): string {
    const location = noteLocation(note)
    if (location === null) {
        return "the commit"
    }

    const name = location.split("/").at(-1) ?? location

    return note.lines?.side === "deletions" ? `${name}, before` : name
}

/**
 * The bar along the foot of the diff while the reader goes through the notes one by one, in the order they sit
 * in the review. It says which note is in view and how many there are, steps to the next and previous one, and
 * deletes the one in view, which brings the one after it into view.
 */
export function NoteWalkBar(props: NoteWalkBarProps) {
    const { note, position, total, chapterNumber } = props.walk
    const state = describeState(note)
    const hasMore = note.kind === "ask" ? note.exchanges.length > 0 : note.replies.length > 0

    return (
        <div className={styles.bar} role="region" aria-label="Going through the notes">
            <span className={styles.position}>
                <span className={styles.title}>Notes</span> · {position} of {total}
            </span>
            <span className={styles.steps}>
                <button
                    type="button"
                    className={styles.iconButton}
                    disabled={position <= 1}
                    aria-label="Previous note"
                    title="Previous note (,)"
                    onClick={() => props.onStep(-1)}
                >
                    <ChevronUpIcon />
                </button>
                <button
                    type="button"
                    className={styles.iconButton}
                    disabled={position >= total}
                    aria-label="Next note"
                    title="Next note (.)"
                    onClick={() => props.onStep(1)}
                >
                    <ChevronDownIcon />
                </button>
            </span>
            <span className={`${styles.tag} ${styles[state.tone]}`}>{state.label}</span>
            <button
                type="button"
                className={styles.place}
                title={`Show this note again: ${noteLocation(note) ?? "the commit"}`}
                onClick={props.onShowAgain}
            >
                chapter {chapterNumber} · {shortPlace(note)}
            </button>
            <span className={styles.spacer} />
            <span className={styles.keys}>
                <Keys>.</Keys> next <Keys>,</Keys> previous <Keys>Esc</Keys> stop
            </span>
            <span className={styles.end}>
                <DeleteNoteButton
                    question={
                        note.kind === "ask"
                            ? hasMore
                                ? "Delete this question and its answers?"
                                : "Delete this question?"
                            : hasMore
                              ? "Delete this note and its replies?"
                              : "Delete this note?"
                    }
                    onDelete={props.onDelete}
                />
                <button
                    type="button"
                    className={styles.iconButton}
                    aria-label="Stop going through the notes"
                    title="Stop going through the notes (Esc)"
                    onClick={props.onStop}
                >
                    <CloseIcon />
                </button>
            </span>
        </div>
    )
}
