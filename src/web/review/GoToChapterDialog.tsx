import { useRef, useState } from "react"

import { Dialog } from "../Dialog"

import styles from "./GoToChapterDialog.module.css"

/**
 * Asks for a chapter number and goes to it on Enter. The keys 1 to 9 go straight to those chapters; this is for
 * a review with more than nine.
 */
export function GoToChapterDialog(props: {
    chapterCount: number
    onGo: (number: number) => void
    onClose: () => void
}) {
    const dialog = useRef<HTMLDialogElement>(null)
    const [text, setText] = useState("")
    const number = Number(text)
    const isValid = Number.isInteger(number) && number >= 1 && number <= props.chapterCount

    return (
        <Dialog ref={dialog} className={styles.dialog} onClose={props.onClose}>
            <form
                method="dialog"
                onSubmit={(event) => {
                    if (isValid) {
                        props.onGo(number)
                    } else {
                        event.preventDefault()
                    }
                }}
            >
                <label className={styles.label}>
                    Go to chapter
                    <input
                        className={styles.input}
                        inputMode="numeric"
                        autoFocus
                        placeholder={`1 to ${props.chapterCount}`}
                        value={text}
                        onChange={(event) => setText(event.target.value.replace(/\D/g, ""))}
                    />
                </label>
                {text !== "" && !isValid && (
                    <p className={styles.note}>This review has chapters 1 to {props.chapterCount}.</p>
                )}
            </form>
        </Dialog>
    )
}
