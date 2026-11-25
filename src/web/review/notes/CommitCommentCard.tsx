import type { ConversationEntry } from "../../../shared/pullRequest"
import { formatDate, formatDay } from "../../format"
import { GitHubMarkdown } from "../../GitHubMarkdown"
import { GitHubIcon } from "../../icons"

import styles from "./Notes.module.css"

/** What a comment on a commit is found by on the page, as a note is by its id. */
export function commitCommentId(entry: ConversationEntry): string {
    return entry.url ?? `${entry.author}/${entry.createdAt}`
}

/**
 * A comment under the pull request that says which commit it is on, shown in that commit's chapter. GitHub has
 * no thread for a commit as a whole, so such a comment is an ordinary one in the pull request's conversation,
 * with a first line that names the commit. Here that line is left out, since the chapter already says it.
 *
 * It cannot be answered or resolved from here: an answer is another comment on the commit.
 */
export function CommitCommentCard(props: { entry: ConversationEntry; words: string }) {
    const { entry } = props

    return (
        <div className={`${styles.note} ${styles.thread}`} data-note-id={commitCommentId(entry)}>
            <div className={styles.heading}>
                <GitHubIcon />
                <span className={styles.kind}>Comment</span>
                <span>the commit</span>
                <span className={styles.headingEnd}>
                    {entry.url && (
                        <a className={styles.link} href={entry.url} target="_blank" rel="noreferrer">
                            Open on GitHub
                        </a>
                    )}
                </span>
            </div>
            <div className={styles.exchange}>
                <div className={styles.commentHeading}>
                    <span className={styles.kind}>{entry.author}</span>
                    <span title={formatDate(entry.createdAt)}>{formatDay(entry.createdAt)}</span>
                </div>
                <div className={styles.answer}>
                    <GitHubMarkdown text={props.words} />
                </div>
            </div>
        </div>
    )
}
