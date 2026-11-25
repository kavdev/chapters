import type { Note } from "../../../shared/note"

import { AskCard } from "./AskCard"
import { NoteCard } from "./NoteCard"
import { NoteComposer } from "./NoteComposer"
import type { NoteEditing } from "./useNoteEditing"

type NotesAtProps = {
    /** The notes at this place, oldest first. */
    entries: readonly { note: Note; hasLostItsLines?: boolean }[]
    /** Whether the composer for a new note or question is open at this place. */
    hasNewNote: boolean
    /** The file the place is in, as the composer names it. Null for the commit itself. */
    fileName: string | null
    editing: NoteEditing
}

/**
 * The notes at one place, a line, a file or the commit, with the composer where it is open: in place of a note
 * that is being changed, or after the notes for a new one.
 */
export function NotesAt(props: NotesAtProps) {
    const { editing } = props
    const { composer } = editing

    return (
        <>
            {props.entries.map(({ note, hasLostItsLines }) =>
                composer?.editing?.id === note.id ? (
                    <NoteComposer key={note.id} composer={composer} fileName={props.fileName} editing={editing} />
                ) : note.kind === "ask" ? (
                    <AskCard key={note.id} note={note} onDelete={() => editing.remove(note)} />
                ) : (
                    <NoteCard
                        key={note.id}
                        note={note}
                        hasLostItsLines={hasLostItsLines}
                        onEdit={() => editing.edit(note)}
                        onDelete={() => editing.remove(note)}
                    />
                ),
            )}
            {props.hasNewNote && composer && !composer.editing && (
                <NoteComposer key="new" composer={composer} fileName={props.fileName} editing={editing} />
            )}
        </>
    )
}
