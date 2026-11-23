import { describePlace } from "./NoteCard"
import styles from "./Notes.module.css"
import { ThreadInput } from "./ThreadInput"
import type { NoteEditing, OpenComposer } from "./useNoteEditing"

/** What the empty box says: what the note will be on. */
function placeholderOf(composer: OpenComposer, fileName: string | null): string {
    if (composer.editing) {
        return "Write a note…"
    }

    const { place } = composer
    const where = place.lines ? describePlace(place) : (fileName ?? "this commit")

    return `Write a note on ${where}…`
}

/** The open composer, drawn where its note will be: a new note, or a note being changed. */
export function NoteComposer(props: {
    composer: OpenComposer
    /** The file the composer is in, as its placeholder names it. Null for the commit itself. */
    fileName: string | null
    editing: NoteEditing
}) {
    const { composer, editing } = props
    const { place } = composer

    return (
        <div className={`${styles.note} ${styles.composer}`}>
            <ThreadInput
                placeholder={placeholderOf(composer, props.fileName)}
                value={composer.text}
                onChange={editing.setText}
                submitLabel="Save"
                busyLabel="Saving…"
                isBusy={editing.isSaving}
                hasFocusAtStart
                focusKey={`${place.path} ${place.lines?.side} ${place.lines?.start} ${place.lines?.end}`}
                error={editing.error ? `The note was not saved. ${editing.error}` : null}
                onSubmit={editing.save}
                onCancel={editing.cancel}
                onEscape={editing.dismiss}
                isAskingToDiscard={composer.isAskingToDiscard}
                onKeep={editing.keep}
            />
        </div>
    )
}
