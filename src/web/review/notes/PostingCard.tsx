import { Chevron } from "../../Chevron"
import { formatDate, formatDay } from "../../format"
import { GitHubMarkdown } from "../../GitHubMarkdown"
import { GitHubIcon } from "../../icons"

import { DeleteNoteButton } from "./NoteCard"
import styles from "./Notes.module.css"
import { useNotesContext } from "./NotesContext"
import { describeLines } from "./ThreadCard"
import type { NoteEditing, PostingComment } from "./useNoteEditing"

/**
 * A comment the reader sent to GitHub, drawn where it was written while it is on its way. It looks like the thread
 * it is about to become, which takes its place once GitHub lists it.
 *
 * One GitHub refused stays, with the reason, so the words are not lost: it can be sent again as it is, put back
 * in a box to change, or dropped.
 */
export function PostingCard(props: { entry: PostingComment; editing: NoteEditing }) {
    const { entry, editing } = props
    const context = useNotesContext()
    const { path, lines } = entry.place

    return (
        <div className={`${styles.note} ${styles.thread}`}>
            <div className={styles.heading}>
                <GitHubIcon />
                {path === null ? (
                    <span className={styles.kind}>Comment</span>
                ) : (
                    // With the mark the thread will fold by, so the words after it stay put when the thread takes over.
                    <span className={styles.collapse}>
                        <Chevron isOpen />
                        <span className={styles.kind}>Thread</span>
                    </span>
                )}
                <span>
                    {path === null ? "the commit" : lines ? `${describeLines(lines)} · 1 comment` : "the whole file"}
                </span>
                <span className={styles.headingEnd}>
                    {entry.failure === null ? (
                        <span role="status" className={styles.shimmer}>
                            Posting…
                        </span>
                    ) : (
                        <>
                            <DeleteNoteButton
                                question="Discard this comment?"
                                label="Discard"
                                onDelete={() => editing.dropPosting(entry)}
                            />
                            <button
                                type="button"
                                className={styles.link}
                                title="Puts the words back in a box, to change them"
                                onClick={() => editing.rewritePosting(entry)}
                            >
                                Edit
                            </button>
                            <button type="button" className={styles.button} onClick={() => editing.postAgain(entry)}>
                                Try again
                            </button>
                        </>
                    )}
                </span>
            </div>
            <div className={`${styles.exchange} ${entry.failure === null ? styles.onItsWay : ""}`}>
                <div className={styles.commentHeading}>
                    <span className={styles.kind}>{context.viewer ?? "You"}</span>
                    <span title={formatDate(entry.createdAt)}>{formatDay(entry.createdAt)}</span>
                </div>
                <div className={styles.answer}>
                    <GitHubMarkdown text={entry.body} />
                </div>
            </div>
            {entry.failure !== null && (
                <p className={styles.error} role="alert">
                    GitHub did not take it. {entry.failure}
                </p>
            )}
        </div>
    )
}
