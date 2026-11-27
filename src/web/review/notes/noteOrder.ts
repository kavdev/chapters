import type { Note } from "../../../shared/note"

/** A chapter as the order of notes needs it: what its commit changes, and its files in the order they are shown. */
export type OrderedChapter = { changeKey: string; files: readonly { path: string }[] }

/**
 * The notes in the order they sit in the review, as reading it from the top meets them: by chapter, then the
 * notes on the commit itself, then each file in the order the pane shows them, a note on the whole file before
 * the notes on its lines, and those by their first line. A note whose commit is not among the chapters is left
 * out, since it has no place to be shown. Notes at the same place keep the order they came in.
 */
export function orderNotes(notes: readonly Note[], chapters: readonly OrderedChapter[]): Note[] {
    const chapterIndex = new Map(chapters.map((chapter, position) => [chapter.changeKey, position]))
    const fileIndex = new Map(
        chapters.map((chapter) => [
            chapter.changeKey,
            new Map(chapter.files.map((file, position) => [file.path, position])),
        ]),
    )

    function placeOf(note: Note): number[] {
        const chapter = chapterIndex.get(note.commit.changeKey) ?? -1
        if (note.path === null) {
            return [chapter, -1, -1, 0]
        }

        // A file the commit no longer changes goes after the ones it does.
        const file = fileIndex.get(note.commit.changeKey)?.get(note.path) ?? Number.MAX_SAFE_INTEGER

        return note.lines === null ? [chapter, file, -1, 0] : [chapter, file, note.lines.start, note.lines.end]
    }

    const placed = notes
        .filter((note) => chapterIndex.has(note.commit.changeKey))
        .map((note) => ({ note, place: placeOf(note) }))
    placed.sort((first, second) => {
        for (const [position, value] of first.place.entries()) {
            const difference = value - (second.place[position] ?? 0)
            if (difference !== 0) {
                return difference
            }
        }

        return 0
    })

    return placed.map((each) => each.note)
}
