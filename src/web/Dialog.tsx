import { createContext, useContext, useEffect, type KeyboardEvent, type ReactNode, type RefObject } from "react"

import styles from "./Dialog.module.css"
import { CloseIcon } from "./icons"

/** What closes the dialog a header or a button is in. */
const CloseContext = createContext<() => void>(() => undefined)

type DialogProps = {
    /** The dialog element, which the dialog's own code closes with `close()`. */
    ref: RefObject<HTMLDialogElement | null>
    /** The dialog's own size, and its layout where it has one, on top of the frame every dialog shares. */
    className?: string
    /**
     * Where the keyboard starts. Left out, the browser puts it on the first control, or on the one marked
     * `autoFocus`. A dialog that is opened to do one thing names that thing, and one that is only read names
     * itself with `"dialog"`, so that no control is drawn with a ring as if it were the thing to press.
     */
    startsOn?: RefObject<HTMLElement | null> | "dialog"
    /** Called when the dialog has closed, by its buttons, by Escape or by a click outside it. */
    onClose: () => void
    onKeyDown?: (event: KeyboardEvent<HTMLDialogElement>) => void
    children: ReactNode
}

/**
 * What every dialog of the page is: a frame over the dimmed page that opens as soon as it is drawn and closes
 * on Escape, on a click on the dimmed area, and on its Close button. What is in it is the dialog's own.
 */
export function Dialog(props: DialogProps) {
    const { ref, startsOn } = props

    // Only on opening: where the keyboard is must not jump when the dialog is drawn again.
    useEffect(() => {
        ref.current?.showModal()
        if (startsOn === "dialog") {
            ref.current?.focus()
        } else {
            startsOn?.current?.focus()
        }
    }, [])

    return (
        <dialog
            ref={ref}
            className={`${styles.dialog} ${props.className ?? ""}`}
            tabIndex={startsOn === "dialog" ? -1 : undefined}
            onClose={props.onClose}
            onKeyDown={props.onKeyDown}
            onClick={(event) => {
                // A click on the dimmed area around the dialog lands on the dialog element itself.
                if (event.target === ref.current) {
                    ref.current.close()
                }
            }}
        >
            <CloseContext value={() => ref.current?.close()}>{props.children}</CloseContext>
        </dialog>
    )
}

/** The top line of a dialog: what the dialog gives it, and the Close button at its end. */
export function DialogHeader(props: { className?: string; closeLabel?: string; children: ReactNode }) {
    const close = useContext(CloseContext)

    return (
        <header className={`${styles.header} ${props.className ?? ""}`}>
            {props.children}
            <button type="button" className={styles.close} aria-label={props.closeLabel ?? "Close"} onClick={close}>
                <CloseIcon />
            </button>
        </header>
    )
}

/** A dialog's title. */
export function DialogTitle(props: { className?: string; children: ReactNode }) {
    return <h2 className={`${styles.title} ${props.className ?? ""}`}>{props.children}</h2>
}

/** The bottom line of a dialog, where its buttons are. */
export function DialogFooter(props: { className?: string; children: ReactNode }) {
    return <footer className={`${styles.footer} ${props.className ?? ""}`}>{props.children}</footer>
}
