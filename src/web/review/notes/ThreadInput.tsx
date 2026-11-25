import { useEffect, useRef } from "react"

import { CloseIcon } from "../../icons"
import { Keys } from "../../Keys"

import styles from "./Notes.module.css"

type ThreadInputProps = {
    placeholder: string
    value: string
    onChange: (value: string) => void
    /** What the button says: "Save", "Reply". */
    submitLabel: string
    /** What it says while that is under way. */
    busyLabel: string
    isBusy: boolean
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

/**
 * The box everything under a line is written in: a new note, a reply. It is only a box until something is
 * typed. Then its buttons come in, and go again when it is emptied.
 *
 * Enter is always a new line. Ctrl+Enter saves the note, and Escape closes a box that can be closed.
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
    const canSubmit = hasWords && !props.isBusy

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
                className={styles.field}
                onKeyDown={(event) => {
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
                            value={props.value}
                            onChange={(event) => props.onChange(event.target.value)}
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
                {hasWords && (
                    <div className={styles.fieldBar}>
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
                                className={`${styles.button} ${styles.primary}`}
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
