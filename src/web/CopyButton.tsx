import { useState } from "react"

import styles from "./CopyButton.module.css"
import { copyText } from "./copyText"
import { CheckIcon, CopyIcon } from "./icons"

/** How long the check stays in place of the copy icon after a copy. */
const CONFIRMATION_MILLISECONDS = 1500

/** A small icon button that copies a text and shows a check for a moment when it has. */
export function CopyButton(props: { text: string; label: string }) {
    const [hasCopied, setHasCopied] = useState(false)

    function copy(): void {
        setHasCopied(copyText(props.text))
        window.setTimeout(() => setHasCopied(false), CONFIRMATION_MILLISECONDS)
    }

    return (
        <button type="button" className={styles.button} title={props.label} aria-label={props.label} onClick={copy}>
            {hasCopied ? <CheckIcon /> : <CopyIcon />}
        </button>
    )
}
