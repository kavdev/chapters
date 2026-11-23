import type { FileReviewState, Progress } from "../../shared/reviewState"

import styles from "./StateIcon.module.css"

type Tone = "done" | "changed" | "partial" | "todo"

const LABELS: Record<Tone, string> = {
    done: "Reviewed",
    changed: "Changed since you reviewed it",
    partial: "Partly reviewed",
    todo: "Not reviewed",
}

function toneOfFile(state: FileReviewState): Tone {
    if (state === "reviewed") {
        return "done"
    }

    return state === "changed" ? "changed" : "todo"
}

function toneOfProgress(progress: Progress): Tone {
    if (progress.total > 0 && progress.reviewed === progress.total) {
        return "done"
    }
    if (progress.changed > 0) {
        return "changed"
    }

    return progress.reviewed > 0 ? "partial" : "todo"
}

/**
 * The mark beside a file or a commit in the rail: a ring that is empty (not reviewed), half filled (partly),
 * dotted (changed since reviewed) or filled with a check (reviewed). Drawn as one SVG on a 12 by 12 grid, so the
 * check sits in the middle at any zoom.
 */
export function StateIcon(props: { file: FileReviewState } | { progress: Progress }) {
    const tone = "file" in props ? toneOfFile(props.file) : toneOfProgress(props.progress)

    return (
        <svg className={`${styles.icon} ${styles[tone]}`} viewBox="0 0 12 12" role="img" aria-label={LABELS[tone]}>
            <title>{LABELS[tone]}</title>
            {tone === "done" ? (
                <>
                    <circle cx="6" cy="6" r="6" fill="currentColor" />
                    <path className={styles.check} d="M3.4 6.2 5.2 8 8.6 4.3" />
                </>
            ) : (
                <>
                    <circle cx="6" cy="6" r="5.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    {tone === "partial" && <path d="M6 0.75a5.25 5.25 0 0 1 0 10.5z" fill="currentColor" />}
                    {tone === "changed" && <circle cx="6" cy="6" r="2.25" fill="currentColor" />}
                </>
            )}
        </svg>
    )
}
