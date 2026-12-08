import { useState, type ReactNode } from "react"

import { Chevron } from "../../Chevron"

import styles from "./Notes.module.css"

/**
 * One message of a conversation: a note's words, a reply under it, a question to Claude, its answer, or a comment
 * on GitHub, on a card or on the pull request's page. Every one is drawn the same way, in a shaded box under a
 * line that says who wrote it, so whose words are whose is plain at a glance wherever it is.
 *
 * Given `startsOpen`, it folds to that line when the line is pressed.
 */
export function Message(props: {
    /** Who wrote it, in bold: "You", "Agent", a GitHub login. An answer from Claude names its model in `details`. */
    author?: string
    /** The rest of that line: when it was written, "not sent", "posting…", Claude's spark and model. */
    details?: ReactNode
    /** Whether a message that folds starts open. One without it doesn't fold. */
    startsOpen?: boolean
    className?: string
    children?: ReactNode
}) {
    const [isOpen, setIsOpen] = useState(props.startsOpen ?? true)
    const className = `${styles.message} ${props.className ?? ""}`
    const heading = (
        <>
            {props.author && <span className={styles.kind}>{props.author}</span>}
            {props.details}
        </>
    )
    const body = props.children && <div className={styles.messageBody}>{props.children}</div>

    if (props.startsOpen === undefined) {
        return (
            <div className={className}>
                <div className={styles.messageHeading}>{heading}</div>
                {body}
            </div>
        )
    }

    return (
        <details className={className} open={isOpen} onToggle={(event) => setIsOpen(event.currentTarget.open)}>
            <summary className={`${styles.messageHeading} ${styles.messageFold}`}>
                <Chevron isOpen={isOpen} />
                {heading}
            </summary>
            {body}
        </details>
    )
}
