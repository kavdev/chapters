import { threadSummary, type ReviewThread } from "../../../shared/reviewThread"

import { CheckStateIcon } from "./CheckStateIcon"
import styles from "./PullRequestPage.module.css"
import { ReadinessRow } from "./ReadinessRow"

/**
 * The pull request's review threads on GitHub: how many are open and how many resolved, and the open ones, each
 * with its file and line, its first words, who started it and the chapter it is in. A line goes to the thread
 * in its chapter. One whose file is in no chapter any more opens on GitHub instead.
 */
export function ThreadsRow(props: {
    threads: readonly ReviewThread[]
    chapterNumbers: ReadonlyMap<string, number>
    onShowThread: (thread: ReviewThread) => void
}) {
    const open = props.threads.filter((thread) => !thread.isResolved)
    const resolved = props.threads.length - open.length
    const counts = [
        ...(open.length > 0 ? [`${open.length} open`] : []),
        ...(resolved > 0 ? [`${resolved} resolved`] : []),
    ]

    return (
        <ReadinessRow
            label="Threads"
            icon={<CheckStateIcon state={open.length > 0 ? "pending" : "passed"} label="Threads" />}
        >
            {counts.join(" · ")}
            {open.length > 0 && (
                <div className={styles.threads}>
                    {open.map((thread) => {
                        const chapter = thread.place ? props.chapterNumbers.get(thread.place.changeKey) : undefined
                        const lines = thread.place?.lines
                        const line =
                            lines && (lines.start === lines.end ? `${lines.end}` : `${lines.start}-${lines.end}`)
                        const fileName = thread.path.split("/").at(-1) ?? thread.path
                        const content = (
                            <>
                                <span className={styles.threadMark} />
                                <span className={styles.threadPlace} title={thread.path}>
                                    {line ? `${fileName}:${line}` : fileName}
                                </span>
                                <span className={styles.stackTitle}>{threadSummary(thread)}</span>
                                <span className={styles.stackState}>
                                    {[
                                        thread.comments[0]?.author,
                                        `${thread.comments.length} ${thread.comments.length === 1 ? "comment" : "comments"}`,
                                        ...(thread.isOutdated ? ["outdated"] : []),
                                        chapter ? `chapter ${chapter}` : "on GitHub",
                                    ]
                                        .filter(Boolean)
                                        .join(" · ")}
                                </span>
                            </>
                        )

                        return chapter ? (
                            <button
                                key={thread.id}
                                type="button"
                                className={`${styles.stackEntry} ${styles.threadEntry}`}
                                title="Show this thread in its chapter"
                                onClick={() => props.onShowThread(thread)}
                            >
                                {content}
                            </button>
                        ) : (
                            <a
                                key={thread.id}
                                className={`${styles.stackEntry} ${styles.threadEntry}`}
                                href={thread.url}
                                target="_blank"
                                rel="noreferrer"
                                title="Its file is in no chapter of this review any more. Opens the thread on GitHub."
                            >
                                {content}
                            </a>
                        )
                    })}
                </div>
            )}
        </ReadinessRow>
    )
}
