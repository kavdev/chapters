import { useState } from "react"

import { ModelPicker } from "../guides/ModelPicker"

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

    return composer.mode === "ask" ? `Ask Claude about ${where}…` : `Write a note on ${where}…`
}

/**
 * Said in place of a box that would post to GitHub, while the reader has a review started there. It leads to the
 * pull request, where the review is submitted or discarded.
 */
export function PendingReviewNotice(props: { url: string }) {
    return (
        <p className={styles.pending}>
            Replies are off while your review on GitHub is in progress.{" "}
            <a className={styles.link} href={`${props.url}/files`} target="_blank" rel="noreferrer">
                Open it on GitHub
            </a>
        </p>
    )
}

/**
 * The open composer, drawn where its note will be: a new note, a note being changed, or a new question to
 * Claude. A question has the model that will answer beside its button, which opens on the one used last.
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
    const { place } = composer

    return (
        <div className={`${styles.note} ${styles.composer} ${isAsk ? styles.ask : ""}`}>
            <ThreadInput
                tone={composer.mode}
                placeholder={placeholderOf(composer, props.fileName)}
                value={composer.text}
                onChange={editing.setText}
                submitLabel={isAsk ? "Ask" : "Save"}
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
                            onChange={(pickedModel, pickedEffort) => {
                                setModel(pickedModel)
                                setEffort(pickedEffort)
                            }}
                        />
                    ) : undefined
                }
                error={
                    editing.error
                        ? `${isAsk ? "The question was not asked." : "The note was not saved."} ${editing.error}`
                        : null
                }
                onSubmit={() => (isAsk ? editing.ask(model, effort) : editing.save())}
                onCancel={editing.cancel}
                onEscape={editing.dismiss}
                isAskingToDiscard={composer.isAskingToDiscard}
                onKeep={editing.keep}
            />
        </div>
    )
}
