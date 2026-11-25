import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useEffect, useRef, useState, type ReactNode } from "react"

import { trpc } from "../../api"

import { CloseIcon } from "../../icons"
import { Keys } from "../../Keys"

import { mentionAt, withMention } from "./mentions"
import styles from "./Notes.module.css"
import { useNotesContext } from "./NotesContext"

type ThreadInputProps = {
    /**
     * A note is the reader's own and is saved. An ask goes to Claude, and is marked in Claude's orange. A reply
     * on GitHub is posted there, and is marked in GitHub's color.
     */
    tone: "note" | "ask" | "github"
    placeholder: string
    value: string
    onChange: (value: string) => void
    /** What the button says: "Save", "Ask", "Reply". */
    submitLabel: string
    /** What it says while that is under way. */
    busyLabel: string
    isBusy: boolean
    /** True while nothing can be typed, as when an answer is still being written. */
    isDisabled?: boolean
    /** Drawn at the left of the buttons, such as the model that will answer. */
    leading?: ReactNode
    /** Takes the keyboard as soon as it is drawn, and again whenever `focusKey` changes. */
    hasFocusAtStart?: boolean
    /** What the box is on. A box moved to another place takes the keyboard there. */
    focusKey?: string
    /** Why the last try failed, when it did. */
    error?: string | null
    onSubmit: () => void
    /** Closes the box. Without it, the box is a standing one that only empties. */
    onCancel?: () => void
    /** What Escape does, when that is not to close the box at once. */
    onEscape?: () => void
    /** True while the box asks whether its words are to be discarded. `onCancel` is yes and `onKeep` is no. */
    isAskingToDiscard?: boolean
    onKeep?: () => void
}

const FIELD_TONES = { note: "", ask: styles.askField ?? "", github: styles.githubField ?? "" }
const BUTTON_TONES = { note: styles.primary ?? "", ask: styles.claude ?? "", github: styles.github ?? "" }

/**
 * The box everything under a line is written in: a new note, a question to Claude, a follow-up, a reply. It is
 * only a box until something is typed. Then its buttons come in, and go again when it is emptied.
 *
 * In a box that posts to GitHub, an @ opens a list of the people and teams that can be mentioned there. It
 * narrows as more is typed, and Tab or Enter finishes the name that is marked.
 *
 * Enter is always a new line. Ctrl+Enter saves the note or sends the question, and Escape closes a box that can
 * be closed.
 *
 * The box is as tall as its words. That is done by the stylesheet and not by measuring: the words are drawn a
 * second time, unseen, in the same cell as the box, and the cell takes their height. A box inside a diff is
 * drawn before the diff has a place for it, and measured then it came out with no height at all.
 */
export function ThreadInput(props: ThreadInputProps) {
    const input = useRef<HTMLTextAreaElement>(null)
    const keep = useRef<HTMLButtonElement>(null)
    const wasAskingToDiscard = useRef(false)
    // The question opens on the answer that loses nothing, as the one a note's Delete asks does. Escape pressed
    // again there is that answer too, and the keyboard goes back to the words.
    useEffect(() => {
        if (props.isAskingToDiscard) {
            keep.current?.focus()
        } else if (wasAskingToDiscard.current) {
            input.current?.focus()
        }
        wasAskingToDiscard.current = props.isAskingToDiscard ?? false
    }, [props.isAskingToDiscard])
    const hasWords = props.value.trim() !== ""
    const canSubmit = hasWords && !props.isBusy && !props.isDisabled

    // The mention being typed, in a box that posts to GitHub, and the names that match it.
    const context = useNotesContext()
    const [caret, setCaret] = useState(0)
    const [marked, setMarked] = useState(0)
    /** Where a list of names was closed with Escape, so it stays closed until another @ is typed. */
    const [closedAt, setClosedAt] = useState<number | null>(null)
    const found = props.tone === "github" ? mentionAt(props.value, caret) : null
    const mention = found && found.start !== closedAt ? found : null
    const names = useQuery(
        trpc.threads.mentionable.queryOptions(
            { reviewId: context.reviewId, typed: mention?.typed ?? "" },
            { enabled: mention !== null, staleTime: 60 * 60_000, placeholderData: keepPreviousData },
        ),
    )
    const offered = mention ? (names.data ?? []) : []
    const markedName = offered[Math.min(marked, offered.length - 1)]

    function finish(handle: string): void {
        if (!mention) {
            return
        }

        const next = withMention(props.value, caret, mention, handle)
        props.onChange(next.text)
        setCaret(next.caret)
        setMarked(0)
        // The caret is put after the name once the box holds the new text.
        requestAnimationFrame(() => {
            input.current?.focus()
            input.current?.setSelectionRange(next.caret, next.caret)
        })
    }

    // The box takes the keyboard a moment after it is drawn: opened from the + in a diff's gutter, the click that
    // opened it would otherwise take the focus back to the page.
    useEffect(() => {
        if (!props.hasFocusAtStart) {
            return
        }

        const frame = requestAnimationFrame(() => {
            input.current?.focus()
            const end = input.current?.value.length ?? 0
            input.current?.setSelectionRange(end, end)
        })

        return () => cancelAnimationFrame(frame)
    }, [props.hasFocusAtStart, props.focusKey])

    return (
        <>
            <div
                className={`${styles.field} ${FIELD_TONES[props.tone]}`}
                onKeyDown={(event) => {
                    // While names are offered, the arrows move over them, Tab or Enter takes one, Escape closes them.
                    if (mention && offered.length > 0) {
                        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                            event.preventDefault()
                            const step = event.key === "ArrowDown" ? 1 : -1
                            setMarked((current) => (current + step + offered.length) % offered.length)

                            return
                        }
                        if (
                            (event.key === "Tab" || event.key === "Enter") &&
                            !event.ctrlKey &&
                            !event.metaKey &&
                            markedName
                        ) {
                            event.preventDefault()
                            finish(markedName.handle)

                            return
                        }
                    }
                    if (mention && event.key === "Escape") {
                        event.preventDefault()
                        event.stopPropagation()
                        setClosedAt(mention.start)

                        return
                    }

                    const isSendKey =
                        event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing
                    if (isSendKey) {
                        event.preventDefault()
                        if (canSubmit) {
                            props.onSubmit()
                        }
                    }
                    if (event.key === "Escape" && props.onCancel) {
                        event.preventDefault()
                        event.stopPropagation()
                        ;(props.onEscape ?? props.onCancel)()
                    }
                }}
            >
                <div className={styles.fieldRow}>
                    <div className={styles.grow} data-words={props.value}>
                        <textarea
                            ref={input}
                            className={styles.input}
                            rows={1}
                            placeholder={props.placeholder}
                            disabled={props.isDisabled}
                            value={props.value}
                            onChange={(event) => {
                                props.onChange(event.target.value)
                                setCaret(event.target.selectionStart)
                                setMarked(0)
                            }}
                            onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
                        />
                    </div>
                    {!hasWords && props.onCancel && (
                        <button
                            type="button"
                            className={styles.dismiss}
                            aria-label="Close"
                            title="Close (Esc)"
                            onClick={props.onCancel}
                        >
                            <CloseIcon />
                        </button>
                    )}
                </div>
                {mention && offered.length > 0 && (
                    <ul className={styles.mentions} role="listbox" aria-label="People and teams to mention">
                        {offered.map((each, position) => (
                            <li key={each.handle} role="option" aria-selected={each === markedName}>
                                <button
                                    type="button"
                                    className={each === markedName ? styles.markedMention : ""}
                                    // The box keeps the keyboard: a press on a name must not take it away.
                                    onMouseDown={(event) => event.preventDefault()}
                                    onMouseEnter={() => setMarked(position)}
                                    onClick={() => finish(each.handle)}
                                >
                                    {each.avatarUrl ? (
                                        <img
                                            className={`${styles.mentionPicture} ${each.isTeam ? styles.ofTeam : ""}`}
                                            src={each.avatarUrl}
                                            alt=""
                                            // A picture that does not load leaves its place empty.
                                            onError={(event) => (event.currentTarget.style.visibility = "hidden")}
                                        />
                                    ) : (
                                        <span className={styles.mentionPicture} />
                                    )}
                                    <span className={styles.kind}>@{each.handle}</span>
                                    {each.name && <span>{each.name}</span>}
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
                {hasWords && (
                    <div className={styles.fieldBar}>
                        {props.leading}
                        <span className={styles.barEnd}>
                            {props.onCancel &&
                                (props.isAskingToDiscard ? (
                                    <span className={styles.confirm} role="group" aria-label="Discard what you typed?">
                                        Discard what you typed?
                                        <button
                                            type="button"
                                            className={`${styles.link} ${styles.danger}`}
                                            onClick={props.onCancel}
                                        >
                                            Discard
                                        </button>
                                        <button
                                            type="button"
                                            className={styles.link}
                                            ref={keep}
                                            onClick={props.onKeep}
                                        >
                                            Keep
                                        </button>
                                    </span>
                                ) : (
                                    <button
                                        type="button"
                                        className={`${styles.button} ${styles.quiet}`}
                                        onClick={props.onCancel}
                                    >
                                        Cancel
                                    </button>
                                ))}
                            <button
                                type="button"
                                className={`${styles.button} ${BUTTON_TONES[props.tone]}`}
                                disabled={!canSubmit}
                                onClick={props.onSubmit}
                            >
                                {props.isBusy ? props.busyLabel : props.submitLabel} <Keys>Ctrl ↵</Keys>
                            </button>
                        </span>
                    </div>
                )}
            </div>
            {props.error && (
                <p className={styles.error} role="alert">
                    {props.error}
                </p>
            )}
        </>
    )
}
