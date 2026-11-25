import type { CheckState, ConversationEntry } from "../../../shared/pullRequest"
import { Chevron } from "../../Chevron"
import { formatDate } from "../../format"
import { GitHubMarkdown } from "../../GitHubMarkdown"
import { ExternalLinkIcon } from "../../icons"

import { CheckStateIcon } from "./CheckStateIcon"
import styles from "./PullRequestPage.module.css"

const VERDICT_TEXTS: Record<NonNullable<ConversationEntry["verdict"]>, { text: string; state: CheckState }> = {
    approved: { text: "approved", state: "passed" },
    changesRequested: { text: "requested changes", state: "failed" },
    commented: { text: "reviewed", state: "skipped" },
    dismissed: { text: "review dismissed", state: "skipped" },
}

/**
 * The comments and reviews under the pull request, oldest first. A review says what it concluded beside its
 * author's name. A bot's comment starts folded, since it is rarely what the reader came for; a review never
 * does, a bot's included, because an approval is.
 *
 * A comment that says which commit it is on is also shown in that commit's chapter, and has a link that goes there.
 */
export function Conversation(props: {
    entries: readonly ConversationEntry[]
    chapterOfComment: (entry: ConversationEntry) => number | null
    onShowComment: (entry: ConversationEntry) => void
}) {
    const comments = props.entries.filter((entry) => entry.verdict === null).length
    const reviews = props.entries.length - comments
    const counts = [
        comments > 0 ? `${comments} ${comments === 1 ? "comment" : "comments"}` : null,
        reviews > 0 ? `${reviews} ${reviews === 1 ? "review" : "reviews"}` : null,
    ].filter((count) => count !== null)

    return (
        <section>
            <h3 className={styles.sectionTitle}>
                Conversation{" "}
                <span className={styles.sectionNote}>{counts.length > 0 ? counts.join(", ") : "Nothing yet"}</span>
            </h3>
            {props.entries.map((entry) => {
                const verdict = entry.verdict ? VERDICT_TEXTS[entry.verdict] : null
                const chapter = props.chapterOfComment(entry)
                const heading = (
                    <>
                        {verdict && <CheckStateIcon state={verdict.state} label={verdict.text} />}
                        <strong>{entry.author}</strong>
                        {entry.isBot && <span className={styles.bot}>bot</span>}
                        {verdict && <span>{verdict.text}</span>}
                        <span className={styles.commentDate}>{formatDate(entry.createdAt)}</span>
                        {chapter !== null && (
                            <button
                                type="button"
                                className={styles.commentChapter}
                                title="Show this comment in its chapter"
                                onClick={(event) => {
                                    // The heading folds the comment when pressed. This press is not for that.
                                    event.preventDefault()
                                    props.onShowComment(entry)
                                }}
                            >
                                Chapter {chapter}
                            </button>
                        )}
                        {entry.url && (
                            <a
                                className={styles.commentLink}
                                href={entry.url}
                                target="_blank"
                                rel="noreferrer"
                                aria-label="Open this comment on GitHub"
                                title="Open this comment on GitHub"
                            >
                                <ExternalLinkIcon />
                            </a>
                        )}
                    </>
                )
                const key = `${entry.author}/${entry.createdAt}/${entry.verdict ?? "comment"}`

                // A review without text of its own is its heading alone, with nothing to unfold.
                if (entry.body.trim() === "") {
                    return (
                        <div key={key} className={`${styles.comment} ${styles.commentHeading}`}>
                            {heading}
                        </div>
                    )
                }

                return (
                    <details key={key} className={styles.comment} open={!entry.isBot || verdict !== null}>
                        <summary className={styles.commentHeading}>
                            <span className={styles.commentFold}>
                                <Chevron isOpen={false} />
                            </span>
                            {heading}
                        </summary>
                        <div className={styles.commentBody}>
                            <GitHubMarkdown text={entry.body} />
                        </div>
                    </details>
                )
            })}
        </section>
    )
}
