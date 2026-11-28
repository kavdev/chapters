import { useRef, type ReactNode } from "react"

import { Dialog } from "../Dialog"

import styles from "./RailSheet.module.css"

/**
 * The chapter list on a phone, where there is no room for it beside the review. It slides in from the left over
 * the review, and closes on a tap beside it, on Escape, and when a chapter or a file is picked from it.
 */
export function RailSheet(props: { onClose: () => void; children: ReactNode }) {
    const dialog = useRef<HTMLDialogElement>(null)

    return (
        <Dialog ref={dialog} className={styles.sheet} startsOn="dialog" onClose={props.onClose}>
            {props.children}
        </Dialog>
    )
}
