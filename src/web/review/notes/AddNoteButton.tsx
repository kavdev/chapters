import { useState } from "react"

import { NoteIcon } from "../../icons"

import { modeOf, wasTouch } from "./askKey"
import { NoteKindMenu } from "./NoteKindMenu"
import styles from "./Notes.module.css"
import type { ComposerMode } from "./useNoteEditing"

/**
 * The button in a file's header, and in the toolbar for the commit, that starts a note on the whole of it. As with the
 * + in a diff, a click with the ask key held starts a question to Claude instead. A tap, which holds no key, opens
 * a menu under the button that asks which.
 */
export function AddNoteButton(props: {
    /** What the note will be on, in words: "this file", "this commit". */
    subject: string
    /** The key that does the same, as the tooltip names it. */
    shortcut: string
    /** Drawn at the size of the toolbar's other icon buttons. */
    isInToolbar?: boolean
    /** Whether a comment on GitHub can be started from it, which needs a pull request. */
    takesComment?: boolean
    onAdd: (mode: ComposerMode) => void
}) {
    const [isChoosing, setIsChoosing] = useState(false)

    return (
        <span className={styles.noteButtonPlace}>
            <button
                type="button"
                className={`${styles.noteButton} ${props.isInToolbar ? styles.inToolbar : ""} ${props.takesComment ? styles.takesComments : ""}`}
                aria-label={`Write a note on ${props.subject}. With Ctrl held, ask Claude about it.${props.takesComment ? " With Alt held, comment on GitHub." : ""}`}
                aria-haspopup="menu"
                aria-expanded={isChoosing}
                title={`Note on ${props.subject} (${props.shortcut}) · Ctrl+click: ask Claude${props.takesComment ? " · Alt+click: comment on GitHub" : ""}`}
                onClick={(event) => (wasTouch() ? setIsChoosing(true) : props.onAdd(modeOf(event)))}
            >
                <NoteIcon />
            </button>
            {isChoosing && (
                <NoteKindMenu
                    heading={props.subject.charAt(0).toUpperCase() + props.subject.slice(1)}
                    takesComment={props.takesComment ?? false}
                    isFloating
                    onChoose={(mode) => {
                        setIsChoosing(false)
                        props.onAdd(mode)
                    }}
                    onDismiss={() => setIsChoosing(false)}
                />
            )}
        </span>
    )
}
