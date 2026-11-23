import type { ReactNode } from "react"

import styles from "./PullRequestPage.module.css"

/** One row of the overview's "Where it stands" list: a mark and a label, then what the row says. */
export function ReadinessRow(props: { label: string; icon: ReactNode; children: ReactNode }) {
    return (
        <div className={styles.row}>
            <dt>
                {props.icon} {props.label}
            </dt>
            <dd>{props.children}</dd>
        </div>
    )
}
