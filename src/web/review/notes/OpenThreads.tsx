import { useMutation } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import type { ChangeState } from "../../../shared/change"
import { noteSummary, type Note } from "../../../shared/note"
import { queryClient, trpc } from "../../api"
import { count } from "../../format"
import { ChatIcon, CheckIcon, ChevronDownIcon, SparkIcon } from "../../icons"
import { Keys } from "../../Keys"
import { useIsPhone } from "../../phone"
import { useShortcuts } from "../../useShortcuts"

import { ChoiceOptions } from "./ClaudeReply"
import noteStyles from "./Notes.module.css"
import { useNotesContext } from "./NotesContext"
import { shortPlace } from "./NoteWalkBar"
import { decisionOf, OPEN_THREAD_STATES, openThreadsOf, type OpenThreadState } from "./noteThreads"
import styles from "./OpenThreads.module.css"

type OpenThreadsProps = {
    /** The review's notes, in the order they sit in it. */
    notes: readonly Note[]
    /** Each chapter's number, by what its commit changes. */
    chapterNumbers: ReadonlyMap<string, number>
    /** True while the bar that goes through the notes runs along the foot of the pane, which this stands clear of. */
    isAboveBar: boolean
    /** Brings a note into view where it sits in the diff. */
    onShowNote: (note: Note) => void
    /** Opens the dialog that copies notes for an agent. */
    onSendNotes: () => void
    /** The changes Claude makes for the notes, or made and has yet to see pushed. Null while there are none. */
    changeState: ChangeState | null
    /** Why Claude cannot be asked to make the changes right now, or null when it can. */
    startBlocker: string | null
    /** Opens the dialog that asks Claude to make what the decided notes ask for. */
    onMakeChanges: () => void
}

const HEADINGS: Record<OpenThreadState, string> = {
    waiting: "Waits on you",
    replying: "Claude is replying",
    failed: "No reply came",
    decided: "Decided",
}

/** Where this browser keeps whether the list is unfolded, so a reload finds it as it was left. */
const UNFOLDED_KEY = "chapters.openThreads"

function readIsUnfolded(): boolean {
    try {
        return window.localStorage.getItem(UNFOLDED_KEY) === "unfolded"
    } catch {
        return false
    }
}

/**
 * How the threads stand as a whole, in a few words: what the pill says, and the list's own first line. What waits
 * on the reader comes before anything Claude is doing.
 */
function standingOf(
    groups: Record<OpenThreadState, Note[]>,
    isMakingChanges: boolean,
): { label: string; tone: "waits" | "claude" | "settled" } {
    const waiting = groups.waiting.length
    if (waiting > 0) {
        return { label: waiting === 1 ? "1 waits on you" : `${waiting} wait on you`, tone: "waits" }
    }
    if (isMakingChanges) {
        return { label: "Claude is making the changes", tone: "claude" }
    }
    if (groups.replying.length > 0) {
        return { label: "Claude is replying", tone: "claude" }
    }

    const failed = groups.failed.length
    if (groups.decided.length === 0) {
        return { label: failed === 1 ? "1 reply did not come" : `${failed} replies did not come`, tone: "settled" }
    }

    return { label: `${count(groups.decided.length, "thread", "threads")} decided`, tone: "settled" }
}

/** One thread of the list: where it is and what the note says, and under that what its state calls for. */
function ThreadRow(props: { note: Note; state: OpenThreadState; chapterNumber: number; onShow: () => void }) {
    const { note, state } = props
    const context = useNotesContext()
    const lastPosition = note.replies.length - 1
    const last = note.replies[lastPosition]
    const askForReply = useMutation(
        trpc.notes.askForReply.mutationOptions({
            onSuccess: () =>
                queryClient.invalidateQueries(trpc.notes.list.queryFilter({ reviewId: context.reviewId })),
        }),
    )
    const decision = state === "decided" ? decisionOf(note) : null
    const beingWritten = note.replies.find((reply) => reply.run?.status === "running")

    return (
        <li className={styles.row}>
            <button
                type="button"
                className={styles.rowHead}
                title="Show this thread in the diff"
                onClick={props.onShow}
            >
                <span className={styles.place}>
                    chapter {props.chapterNumber} · {shortPlace(note)}
                </span>
                <span className={styles.words}>{noteSummary(note)}</span>
            </button>
            {state === "waiting" && last?.choice && (
                <div className={styles.under}>
                    <ChoiceOptions note={note} position={lastPosition} isCompact />
                </div>
            )}
            {state === "waiting" && last?.author === "agent" && (
                <p className={`${styles.under} ${styles.said}`}>An agent replied: {last.body.trim()}</p>
            )}
            {state === "replying" && (
                <p className={`${styles.under} ${noteStyles.reading}`} role="status">
                    <span className={noteStyles.working}>
                        <SparkIcon />
                    </span>
                    <span className={noteStyles.shimmer}>{beingWritten?.run?.activity ?? "Claude is starting"}…</span>
                </p>
            )}
            {state === "failed" && (
                <p className={`${styles.under} ${styles.lost}`}>
                    <span className={styles.said}>{askForReply.error?.message ?? last?.run?.error}</span>
                    <button
                        type="button"
                        className={noteStyles.link}
                        disabled={askForReply.isPending}
                        title="Asks Claude for the reply again"
                        onClick={() =>
                            askForReply.mutate({
                                reviewId: context.reviewId,
                                noteId: note.id,
                                model: context.askModel,
                                effort: context.askEffort,
                            })
                        }
                    >
                        Try again
                    </button>
                </p>
            )}
            {decision && (
                <p className={`${styles.under} ${styles.decision}`}>
                    <CheckIcon />
                    <span className={styles.said}>{decision}</span>
                </p>
            )}
        </li>
    )
}

/**
 * The reader's open threads, floating at the window's lower right corner: every note whose conversation is not
 * over, from anywhere in the review.
 *
 * - Folded, it is a pill that says what waits on the reader. `W` or a press unfolds it into the list.
 * - The list has what waits on the reader first, then what Claude is replying under, then what is decided and
 *   has yet to be sent.
 * - A row brings its note into view in its chapter. A choice Claude put can be made in the row itself.
 * - Once every decision is taken, its foot asks Claude to make the changes the notes ask for.
 * - It is not there at all while the review has no open thread.
 */
export function OpenThreads(props: OpenThreadsProps) {
    const isPhone = useIsPhone()
    const [isUnfolded, setIsUnfolded] = useState(readIsUnfolded)
    const groups = openThreadsOf(props.notes)
    const total = OPEN_THREAD_STATES.reduce((sum, state) => sum + groups[state].length, 0)
    const hasThreads = total > 0

    function setUnfolded(next: boolean): void {
        setIsUnfolded(next)
        try {
            window.localStorage.setItem(UNFOLDED_KEY, next ? "unfolded" : "folded")
        } catch {
            // A browser that keeps nothing still folds and unfolds, until the page is loaded again.
        }
    }

    useShortcuts({ w: () => hasThreads && setUnfolded(!isUnfolded) })

    // A notice in the same corner stands above the pill instead of over it.
    useEffect(() => {
        document.documentElement.toggleAttribute("data-open-threads", hasThreads)

        return () => document.documentElement.removeAttribute("data-open-threads")
    }, [hasThreads])

    if (!hasThreads) {
        return null
    }

    const standing = standingOf(groups, props.changeState?.status === "running")
    const standingLine = (
        <span className={`${styles.standing} ${styles[standing.tone] ?? ""}`}>
            {standing.tone === "claude" && (
                <span className={noteStyles.working}>
                    <SparkIcon />
                </span>
            )}
            {standing.tone === "settled" && <CheckIcon />}
            {standing.label}
        </span>
    )
    const anchor = `${styles.anchor} ${props.isAboveBar ? styles.aboveBar : ""} ${isUnfolded ? styles.unfolded : ""}`

    if (!isUnfolded) {
        return (
            <div className={anchor}>
                <button
                    type="button"
                    className={styles.pill}
                    aria-expanded={false}
                    title="Open threads: the notes that wait on you, on Claude, or to be sent (W)"
                    onClick={() => setUnfolded(true)}
                >
                    <ChatIcon />
                    <span className={styles.title}>Threads</span>
                    {standingLine}
                </button>
            </div>
        )
    }

    return (
        <div className={anchor}>
            <section className={styles.panel} aria-label="Open threads" data-appears="above">
                <header className={styles.header}>
                    <h2 className={styles.title}>Open threads</h2>
                    {standingLine}
                    <button
                        type="button"
                        className={styles.fold}
                        aria-expanded
                        aria-label="Fold the open threads"
                        title="Fold (W)"
                        onClick={() => setUnfolded(false)}
                    >
                        <ChevronDownIcon />
                    </button>
                </header>

                <div className={styles.list}>
                    {OPEN_THREAD_STATES.map((state) =>
                        groups[state].length === 0 ? null : (
                            <section key={state} className={styles[state]}>
                                <h3 className={styles.groupTitle}>
                                    {HEADINGS[state]} <span className={styles.groupCount}>{groups[state].length}</span>
                                </h3>
                                <ul>
                                    {groups[state].map((note) => (
                                        <ThreadRow
                                            key={note.id}
                                            note={note}
                                            state={state}
                                            chapterNumber={props.chapterNumbers.get(note.commit.changeKey) ?? 0}
                                            onShow={() => {
                                                // On a phone the list covers the diff the note is in.
                                                if (isPhone) {
                                                    setUnfolded(false)
                                                }
                                                props.onShowNote(note)
                                            }}
                                        />
                                    ))}
                                </ul>
                            </section>
                        ),
                    )}
                </div>

                <footer className={styles.footer}>
                    <span className={styles.footerNote}>
                        {groups.decided.length} of {total} decided
                    </span>
                    <button
                        type="button"
                        className={styles.button}
                        title="Opens the notes, to copy the decided ones as one message for an agent."
                        onClick={props.onSendNotes}
                    >
                        Copy for an agent… <Keys>T</Keys>
                    </button>
                    <button
                        type="button"
                        className={`${styles.button} ${styles.primary} ${props.startBlocker === null ? "" : styles.held}`}
                        aria-disabled={props.startBlocker !== null}
                        title={
                            props.startBlocker ??
                            "Has Claude make what the decided notes ask for, in a checkout of its own. It asks first."
                        }
                        onClick={() => props.startBlocker === null && props.onMakeChanges()}
                    >
                        Make the changes…
                    </button>
                </footer>
            </section>
        </div>
    )
}
