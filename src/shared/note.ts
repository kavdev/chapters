import type { Note } from "./note.schema"

// The types inferred from the schemas, handed on so that code which validates nothing never imports zod.
export type { CommitReference, LineSide, Note, NoteDraft, NoteLines } from "./note.schema"

/** The words of a note in one line. */
export function noteSummary(note: Note): string {
    return note.body.replace(/\s+/g, " ").trim()
}
