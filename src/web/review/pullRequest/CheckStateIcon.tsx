import type { CheckState } from "../../../shared/pullRequest"

import styles from "./CheckStateIcon.module.css"

const LABELS: Record<CheckState, string> = {
    passed: "Passed",
    failed: "Failed",
    pending: "Running",
    skipped: "Skipped",
}

/**
 * The mark beside a check, or beside a line of the pull request's readiness: a green disc with a check (passed),
 * a red disc with a cross (failed), an amber ring with a dot (still running, or waited on) and a faint ring with
 * a bar (skipped, or nothing to say). It is drawn on the same 12 by 12 grid as the reviewed marks in the rail.
 */
export function CheckStateIcon(props: { state: CheckState; label?: string }) {
    const { state } = props
    const label = props.label ?? LABELS[state]

    return (
        <svg className={`${styles.icon} ${styles[state]}`} viewBox="0 0 12 12" role="img" aria-label={label}>
            <title>{label}</title>
            {state === "passed" && (
                <>
                    <circle cx="6" cy="6" r="6" fill="currentColor" />
                    <path className={styles.glyph} d="M3.4 6.2 5.2 8 8.6 4.3" />
                </>
            )}
            {state === "failed" && (
                <>
                    <circle cx="6" cy="6" r="6" fill="currentColor" />
                    <path className={styles.glyph} d="M4 4l4 4M8 4l-4 4" />
                </>
            )}
            {state === "pending" && (
                <>
                    <circle cx="6" cy="6" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    <circle cx="6" cy="6" r="2.25" fill="currentColor" />
                </>
            )}
            {state === "skipped" && (
                <>
                    <circle cx="6" cy="6" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    <path d="M3.75 6h4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
                </>
            )}
        </svg>
    )
}
