import { NoteIcon } from "../../icons"

import styles from "./Notes.module.css"

/** The button in a file's header, and in the toolbar for the commit, that starts a note on the whole of it. */
export function AddNoteButton(props: {
    /** What the note will be on, in words: "this file", "this commit". */
    subject: string
    /** The key that does the same, as the tooltip names it. */
    shortcut: string
    /** Drawn at the size of the toolbar's other icon buttons. */
    isInToolbar?: boolean
    onAdd: () => void
}) {
    return (
        <button
            type="button"
            className={`${styles.noteButton} ${props.isInToolbar ? styles.inToolbar : ""}`}
            aria-label={`Write a note on ${props.subject}`}
            title={`Note on ${props.subject} (${props.shortcut})`}
            onClick={props.onAdd}
        >
            <NoteIcon />
        </button>
    )
}
