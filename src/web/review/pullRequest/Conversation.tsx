import type { CheckState, ConversationEntry } from "../../../shared/pullRequest"
import { formatDate } from "../../format"
import { GitHubMarkdown } from "../../GitHubMarkdown"
import { ExternalLinkIcon } from "../../icons"
import { Message } from "../notes/Message"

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
        <section className={styles.conversation}>
            <h3 className={styles.sectionTitle}>
                Conversation{" "}
                <span className={styles.sectionNote}>{counts.length > 0 ? counts.join(", ") : "Nothing yet"}</span>
            </h3>
            {props.entries.map((entry) => {
                const verdict = entry.verdict ? VERDICT_TEXTS[entry.verdict] : null
                const chapter = props.chapterOfComment(entry)
                const details = (
                    <>
                        {entry.isBot && <span className={styles.bot}>bot</span>}
                        {verdict && <CheckStateIcon state={verdict.state} label={verdict.text} />}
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
                // A review without text of its own is its heading alone, with nothing to unfold.
                const hasText = entry.body.trim() !== ""

                return (
                    <Message
                        key={`${entry.author}/${entry.createdAt}/${entry.verdict ?? "comment"}`}
                        className={styles.comment}
                        author={entry.author}
                        details={details}
                        startsOpen={hasText ? !entry.isBot || verdict !== null : undefined}
                    >
                        {hasText && <GitHubMarkdown text={entry.body} />}
                    </Message>
                )
            })}
        </section>
    )
}
