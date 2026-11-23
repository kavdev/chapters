import type { ReactNode } from "react"

import styles from "./MessagePage.module.css"
import { runtime } from "./runtime"

/** The logo beside the name, as the page's signature wherever there is no review on screen to speak for it. */
export function Logomark() {
    return (
        // It leads to the list of reviews, so a page with nothing to show is not a dead end.
        <a className={styles.logomark} href="#" title="All reviews">
            <img src={`${runtime.serverUrl}/logo.svg`} alt="" width="22" height="22" />
            Chapters
        </a>
    )
}

/**
 * A page that has something to say instead of a review to show: nothing to review, a review that can't be read,
 * a page the server doesn't accept. It carries the logomark, a short title and the explanation.
 */
export function MessagePage(props: { title: string; children: ReactNode }) {
    return (
        <div className={styles.page}>
            <Logomark />
            <h1 className={styles.title}>{props.title}</h1>
            <div className={styles.text}>{props.children}</div>
        </div>
    )
}
