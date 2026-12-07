import { useState } from "react"

import type { GuideEffort, GuideModel } from "../../../shared/review"
import { ModelPicker } from "../guides/ModelPicker"

import { ReplyControls } from "./ClaudeReply"
import { describePlace } from "./NoteCard"
import styles from "./Notes.module.css"
import { useNotesContext } from "./NotesContext"
import { ThreadInput } from "./ThreadInput"
import type { NoteEditing, OpenComposer } from "./useNoteEditing"

/** What the empty box says: what will be written, and on what. */
function placeholderOf(composer: OpenComposer, fileName: string | null): string {
    if (composer.editing) {
        return "Write a note…"
    }

    const { place } = composer
    const where = place.lines ? describePlace(place) : (fileName ?? "this commit")

    if (composer.mode === "github") {
        return `Comment on GitHub on ${where}…`
    }

    return composer.mode === "ask" ? `Ask Claude about ${where}…` : `Write a note on ${where}…`
}

/**
 * Said in place of a box that would post to GitHub, while the reader has a review started there. It leads to the
 * pull request, where the review is submitted or discarded.
 */
export function PendingReviewNotice(props: {
    url: string
    /** Says it in a few words, for under each thread of a file, where the long form would repeat. */
    isShort?: boolean
    onDismiss?: () => void
}) {
    return (
        <p className={styles.pending}>
            {props.isShort
                ? "Replies are off while your review on GitHub is in progress."
                : "You have a review in progress on GitHub. Until it is submitted or discarded there, GitHub keeps a reply hidden inside it and takes no new comment."}{" "}
            <a className={styles.link} href={`${props.url}/files`} target="_blank" rel="noreferrer">
                Open it on GitHub
            </a>
            {props.onDismiss && (
                <button type="button" className={styles.link} onClick={props.onDismiss}>
                    Close
                </button>
            )}
        </p>
    )
}

/**
 * The open composer, drawn where its note will be: a new note, a note being changed, or a new question to
 * Claude. A question has the model that will answer beside its button, which opens on the one used last. A new
 * note has the switch that has Claude reply under it, and the model that will while the switch is on.
 */
export function NoteComposer(props: {
    composer: OpenComposer
    /** The file the composer is in, as its placeholder names it. Null for the commit itself. */
    fileName: string | null
    editing: NoteEditing
}) {
    const { composer, editing } = props
    const context = useNotesContext()
    const [model, setModel] = useState(context.askModel)
    const [effort, setEffort] = useState(context.askEffort)
    const isAsk = composer.mode === "ask"
    const isComment = composer.mode === "github"
    const isNewNote = composer.mode === "note" && !composer.editing
    const { place } = composer
    const setModelAndEffort = (pickedModel: GuideModel, pickedEffort: GuideEffort): void => {
        setModel(pickedModel)
        setEffort(pickedEffort)
    }

    // GitHub has no place for a comment on some lines. Started from the keyboard on one, the box says why.
    if (isComment && composer.refusal) {
        return (
            <div className={`${styles.note} ${styles.thread}`}>
                <p className={styles.pending}>
                    {composer.refusal}
                    <button type="button" className={styles.link} onClick={editing.cancel}>
                        Close
                    </button>
                </p>
            </div>
        )
    }

    // GitHub hides a comment inside a review the reader has started there, so none is written from here.
    if (isComment && context.pendingReviewUrl) {
        return (
            <div className={`${styles.note} ${styles.thread}`}>
                <PendingReviewNotice url={context.pendingReviewUrl} onDismiss={editing.cancel} />
            </div>
        )
    }

    return (
        <div
            className={`${styles.note} ${styles.composer} ${isAsk ? styles.ask : ""} ${isComment ? styles.thread : ""}`}
        >
            <ThreadInput
                tone={composer.mode}
                placeholder={placeholderOf(composer, props.fileName)}
                value={composer.text}
                onChange={editing.setText}
                submitLabel={isComment ? "Comment on GitHub" : isAsk ? "Ask" : "Save"}
                busyLabel={isAsk ? "Asking…" : "Saving…"}
                isBusy={isAsk ? editing.isAsking : editing.isSaving}
                hasFocusAtStart
                focusKey={`${composer.mode} ${place.path} ${place.lines?.side} ${place.lines?.start} ${place.lines?.end}`}
                leading={
                    isAsk ? (
                        <ModelPicker
                            model={model}
                            effort={effort}
                            title="The model that answers, and how hard it thinks"
                            isCompact
                            onChange={setModelAndEffort}
                        />
                    ) : isNewNote ? (
                        <ReplyControls model={model} effort={effort} onChange={setModelAndEffort} />
                    ) : undefined
                }
                error={
                    editing.error
                        ? `${isAsk ? "The question was not asked." : "The note was not saved."} ${editing.error}`
                        : null
                }
                onSubmit={() =>
                    isComment
                        ? editing.post()
                        : isAsk
                          ? editing.ask(model, effort)
                          : editing.save(isNewNote && context.claudeReplies ? { model, effort } : null)
                }
                onCancel={editing.cancel}
                onEscape={editing.dismiss}
                isAskingToDiscard={composer.isAskingToDiscard}
                onKeep={editing.keep}
            />
        </div>
    )
}
