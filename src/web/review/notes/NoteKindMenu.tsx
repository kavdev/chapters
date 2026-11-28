import { useEffect, useRef } from "react"

import { GitHubIcon, NoteIcon, SparkIcon } from "../../icons"

import styles from "./Notes.module.css"
import type { ComposerMode } from "./useNoteEditing"

/**
 * What a tap on a line, or on a note button, is to start: a note, a question to Claude, or a comment on GitHub.
 * A mouse says it with the key held during the click. A finger holds no key, so this asks, and the box opens
 * once the reader has answered. A tap anywhere else closes it.
 */
export function NoteKindMenu(props: {
    /** What the words will be on, as a heading for the menu: "Line 42", "This file". */
    heading: string
    /** Whether a comment on GitHub can be started, which needs a pull request. */
    takesComment: boolean
    /** Why GitHub takes no comment here, when it takes none. */
    refusal?: string | null
    /** Hangs under the button that opened it, instead of taking its place in the flow of the page. */
    isFloating?: boolean
    onChoose: (mode: ComposerMode) => void
    onDismiss: () => void
}) {
    const menu = useRef<HTMLDivElement>(null)
    const dismiss = useRef(props.onDismiss)
    dismiss.current = props.onDismiss

    useEffect(() => {
        function closeOnOutsidePress(event: PointerEvent): void {
            if (!menu.current?.contains(event.target as Node)) {
                dismiss.current()
            }
        }

        document.addEventListener("pointerdown", closeOnOutsidePress)

        return () => document.removeEventListener("pointerdown", closeOnOutsidePress)
    }, [])

    return (
        <div
            ref={menu}
            className={`${styles.kindMenu} ${props.isFloating ? styles.floating : ""}`}
            role="menu"
            aria-label={props.heading}
            data-appears="below"
        >
            <p className={styles.kindHeading}>{props.heading}</p>
            <button type="button" role="menuitem" className={styles.kindOption} onClick={() => props.onChoose("note")}>
                <NoteIcon />
                Note
            </button>
            <button
                type="button"
                role="menuitem"
                className={`${styles.kindOption} ${styles.kindAsk}`}
                onClick={() => props.onChoose("ask")}
            >
                <SparkIcon />
                Ask Claude
            </button>
            {props.takesComment && (
                <button
                    type="button"
                    role="menuitem"
                    className={`${styles.kindOption} ${styles.kindComment}`}
                    disabled={Boolean(props.refusal)}
                    onClick={() => props.onChoose("github")}
                >
                    <GitHubIcon />
                    Comment on GitHub
                </button>
            )}
            {props.takesComment && props.refusal && <p className={styles.kindRefusal}>{props.refusal}</p>}
        </div>
    )
}
