import type { AnnotationSide, DiffLineAnnotation, FileDiffMetadata, SelectedLineRange } from "@pierre/diffs"
import { FileDiff, type FileDiffOptions } from "@pierre/diffs/react"
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react"

import type { LineSide, Note } from "../../../shared/note"
import type { CommentableLines, ReviewThread } from "../../../shared/reviewThread"

import { heldMode, modeOf, wasTouch } from "./askKey"
import { commentLines, isUnchangedOldSide, textOfLines } from "./lines"
import { describePlace } from "./NoteCard"
import { NoteKindMenu } from "./NoteKindMenu"
import styles from "./Notes.module.css"
import { NotesAt } from "./NotesAt"
import { PostingCard } from "./PostingCard"
import { ThreadCard } from "./ThreadCard"
import type { ComposerMode, NoteEditing } from "./useNoteEditing"

/** What an annotation in the diff stands for: the notes drawn under one line of one side. */
type NoteGroup = { key: string }

/** Lines of one side of the diff, first to last. */
type LineRange = { side: LineSide; start: number; end: number }

type NotedFileDiffProps = {
    path: string
    fileName: string
    diff: FileDiffMetadata
    options: FileDiffOptions<undefined, undefined>
    /** The file's notes that have a place in the diff, with the line each is drawn under. */
    notes: readonly { note: Note; side: LineSide; line: number }[]
    /** The pull request's GitHub threads whose lines are in this diff. Each is drawn under its last line. */
    threads: readonly ReviewThread[]
    /** Where GitHub takes a comment in this file. Undefined while that is not known, or for no pull request. */
    commentable: CommentableLines | undefined
    /** Whether the review is of a pull request, so that a comment on GitHub can be started at all. */
    isPullRequest: boolean
    editing: NoteEditing
}

const groupKey = (side: LineSide, line: number): string => `${side}:${line}`

/**
 * How many lines are being picked, beside the pointer while it drags across the line numbers. It sits to the
 * right of the pointer, over the code, so it covers no line number.
 */
function DragCount(props: { lines: number }) {
    const [position, setPosition] = useState<{ left: number; top: number } | null>(null)

    useEffect(() => {
        const follow = (event: PointerEvent): void => setPosition({ left: event.clientX + 48, top: event.clientY - 9 })
        window.addEventListener("pointermove", follow)

        return () => window.removeEventListener("pointermove", follow)
    }, [])

    return position ? (
        <span className={styles.dragCount} style={position}>
            {props.lines} lines
        </span>
    ) : null
}

/**
 * A file's diff with the reader's notes in it. A note is started from the + that follows the pointer down the
 * line numbers, or by dragging across line numbers for a range. With Ctrl held, either starts a question to
 * Claude instead, and with Alt held a comment on GitHub. GitHub has no place for a comment on some lines: on one
 * of those the + is dimmed while Alt is held and says why, and a click does nothing. Notes and the open composer are drawn under the last line they are on.
 *
 * The lines are lit while they are dragged across. Once the composer is open on a range, the range can still be
 * changed: dragging its first or its last line number moves that end, and Shift+click on a line number moves the
 * end nearer to it.
 *
 * The diff also says which line the pointer is on, so a key can pick that line. A picked line is lit like a range
 * of one.
 *
 * A finger holds no key, so on a touch screen a tap on a line number, or a drag down the numbers, lights the lines
 * and opens a menu under them that asks what to write. The box opens once that is answered.
 */
export function NotedFileDiff(props: NotedFileDiffProps) {
    const { path, diff, editing } = props

    /** The composer's lines, when it is open for a new note on lines of this file. */
    const composer = editing.composer
    const newNoteLines = composer && !composer.editing && composer.place.path === path ? composer.place.lines : null
    /** The lines being dragged across, until the pointer lets go. */
    const [dragged, setDragged] = useState<LineRange | null>(null)
    /** While an end of the composer's range is dragged: the line of its other end, which stays where it is. */
    const heldEnd = useRef<number | null>(null)

    /** Why GitHub takes no comment on the line the pointer is on, or null when it does. */
    const [refusal, setRefusal] = useState<string | null>(null)

    /** The lines a finger picked, while the menu under them asks what to write on them. */
    const [choosing, setChoosing] = useState<LineRange | null>(null)
    const choosingTaken = choosing && props.isPullRequest ? commentLines(diff, props.commentable, choosing) : null

    function startOn(range: LineRange, mode?: ComposerMode): void {
        let lines = range
        if (mode === "github") {
            const taken = commentLines(diff, props.commentable, range)
            if ("reason" in taken) {
                return
            }
            lines = taken
        }

        const text = textOfLines(diff, lines.side, lines.start, lines.end) ?? ""
        // A note in the left column says whether its lines are removed or only numbered as before.
        const isUnchanged = isUnchangedOldSide(diff, lines) || undefined
        editing.start({ path, lines: { ...lines, text, isUnchanged } }, mode)
    }

    /** The lines a selection of the diff library covers, with the held end in place of where the drag began. */
    function rangeOf(selection: SelectedLineRange): LineRange {
        // A range dragged from one side of a split diff to the other is taken as the line it ended on.
        const side = selection.endSide ?? selection.side ?? "additions"
        const isOneSide = (selection.side ?? side) === side
        const from = isOneSide ? (heldEnd.current ?? selection.start) : selection.end

        return { side, start: Math.min(from, selection.end), end: Math.max(from, selection.end) }
    }

    /** The comments on lines of this file that are on their way to GitHub, or that it refused. */
    const posting = useMemo(
        () => editing.posting.filter((entry) => entry.place.path === path && entry.place.lines),
        [editing.posting, path],
    )

    /** The line of this file that was picked from the keyboard, when one is. */
    const pickedLines = editing.selection?.path === path ? editing.selection.lines : null

    /**
     * Why GitHub takes no comment on the line picked from the keyboard, when it takes none. The diff's own styles
     * say it beside that line while Alt is held, as the + does for the line under the pointer.
     */
    const pickedTaken =
        pickedLines && props.isPullRequest && props.commentable
            ? commentLines(diff, props.commentable, pickedLines)
            : null
    const pickedRefusal = pickedTaken && "reason" in pickedTaken ? pickedTaken.reason : null

    // The diff's options are built once. They reach the latest state through this.
    const commentable = props.commentable
    const latest = useRef({ startOn, rangeOf, newNoteLines, diff, commentable, setHovered: editing.setHovered })
    latest.current = { startOn, rangeOf, newNoteLines, diff, commentable, setHovered: editing.setHovered }
    // A diff that goes away takes the line the pointer was on with it.
    useEffect(() => () => latest.current.setHovered(null), [])

    const options = useMemo((): FileDiffOptions<NoteGroup, undefined> => {
        const withNotes = {
            ...props.options,
            enableGutterUtility: true,
            enableLineSelection: true,
            onLineEnter: (line: { lineNumber: number; annotationSide: AnnotationSide }) => {
                const { lineNumber: number, annotationSide: side } = line
                const text = textOfLines(latest.current.diff, side, number, number) ?? ""
                latest.current.setHovered({ path, lines: { side, start: number, end: number, text } })

                const taken = commentLines(latest.current.diff, latest.current.commentable, {
                    side,
                    start: number,
                    end: number,
                })
                setRefusal("reason" in taken ? taken.reason : null)
            },
            onLineLeave: () => latest.current.setHovered(null),
            onLineSelectionStart: (selection: SelectedLineRange | null) => {
                const lines = latest.current.newNoteLines
                heldEnd.current = null
                // A press on the first or the last line of the composer's range drags that end.
                const isOnOneLine = selection !== null && selection.start === selection.end
                if (
                    isOnOneLine &&
                    lines &&
                    lines.start !== lines.end &&
                    (selection.side ?? lines.side) === lines.side
                ) {
                    if (selection.start === lines.start) {
                        heldEnd.current = lines.end
                    } else if (selection.start === lines.end) {
                        heldEnd.current = lines.start
                    }
                }
            },
            onLineSelectionChange: (selection: SelectedLineRange | null) => {
                setDragged(selection ? latest.current.rangeOf(selection) : null)
            },
            onLineSelectionEnd: (selection: SelectedLineRange | null) => {
                setDragged(null)
                if (selection && wasTouch()) {
                    setChoosing(latest.current.rangeOf(selection))
                } else if (selection) {
                    // The composer that is open keeps what it is, unless a key says what the words are to be.
                    const mode = heldMode()
                    latest.current.startOn(latest.current.rangeOf(selection), mode === "note" ? undefined : mode)
                } else {
                    // A second tap on the line the menu is open for lets go of it.
                    setChoosing(null)
                }
                heldEnd.current = null
            },
        }

        // The options are the same but for the kind of annotation they are told to expect.
        return withNotes as unknown as FileDiffOptions<NoteGroup, undefined>
    }, [props.options, path])

    // The lines something is drawn under. The diff draws all of its lines again whenever it is handed a new list of
    // them, so the list is made again only when the lines change: not on each key typed in the box, which draws
    // this file again with its notes and threads in new arrays.
    const places = new Set<string>()
    for (const placed of props.notes) {
        places.add(groupKey(placed.side, placed.line))
    }
    for (const thread of props.threads) {
        if (thread.place?.lines) {
            places.add(groupKey(thread.place.lines.side, thread.place.lines.end))
        }
    }
    for (const entry of posting) {
        if (entry.place.lines) {
            places.add(groupKey(entry.place.lines.side, entry.place.lines.end))
        }
    }
    if (newNoteLines) {
        places.add(groupKey(newNoteLines.side, newNoteLines.end))
    }
    if (choosing) {
        places.add(groupKey(choosing.side, choosing.end))
    }
    const placeKeys = [...places].join(" ")

    const annotations = useMemo(
        (): DiffLineAnnotation<NoteGroup>[] =>
            placeKeys === ""
                ? []
                : placeKeys.split(" ").map((key) => {
                      const [side, line] = key.split(":") as [LineSide, string]

                      return { side, lineNumber: Number(line), metadata: { key } }
                  }),
        [placeKeys],
    )

    const lit = dragged ?? choosing ?? newNoteLines ?? pickedLines

    return (
        <>
            <FileDiff
                // Which column the lit lines are in, for the diff's own styles: in two columns only that one is lit.
                style={
                    lit
                        ? ({
                              "--chapters-lit-side": lit.side,
                              ...(pickedRefusal && lit === pickedLines
                                  ? { "--chapters-no-comment": JSON.stringify(pickedRefusal) }
                                  : {}),
                          } as CSSProperties)
                        : undefined
                }
                fileDiff={diff}
                options={options}
                lineAnnotations={annotations}
                selectedLines={lit ? { side: lit.side, start: lit.start, end: lit.end } : null}
                renderAnnotation={(annotation) => {
                    const key = annotation.metadata.key
                    const entries = props.notes.filter((placed) => groupKey(placed.side, placed.line) === key)
                    const hasNewNote = newNoteLines !== null && groupKey(newNoteLines.side, newNoteLines.end) === key

                    const threads = props.threads.filter(
                        (thread) =>
                            thread.place?.lines && groupKey(thread.place.lines.side, thread.place.lines.end) === key,
                    )

                    const onTheirWay = posting.filter(
                        (entry) =>
                            entry.place.lines && groupKey(entry.place.lines.side, entry.place.lines.end) === key,
                    )

                    const where = choosing && describePlace({ path, lines: { ...choosing, text: "" } })

                    // What GitHub's reviewers said about a line comes before the reader's own notes on it. The menu
                    // that asks what to write comes first of all, right under the line it is for.
                    return (
                        <>
                            {choosing && where && groupKey(choosing.side, choosing.end) === key && (
                                <NoteKindMenu
                                    heading={where.charAt(0).toUpperCase() + where.slice(1)}
                                    takesComment={props.isPullRequest}
                                    refusal={choosingTaken && "reason" in choosingTaken ? choosingTaken.reason : null}
                                    onChoose={(mode) => {
                                        setChoosing(null)
                                        startOn(choosing, mode)
                                    }}
                                    onDismiss={() => setChoosing(null)}
                                />
                            )}
                            {threads.map((thread) => (
                                <ThreadCard key={thread.id} thread={thread} />
                            ))}
                            {onTheirWay.map((entry) => (
                                <PostingCard key={entry.key} entry={entry} editing={editing} />
                            ))}
                            <NotesAt
                                entries={entries}
                                hasNewNote={hasNewNote}
                                fileName={props.fileName}
                                editing={editing}
                            />
                        </>
                    )
                }}
                renderGutterUtility={(getHoveredLine) => (
                    <button
                        type="button"
                        className={`${styles.addButton} ${props.isPullRequest ? styles.takesComments : ""} ${refusal ? styles.noComment : ""}`}
                        aria-label={`Write a note on this line. With Ctrl held, ask Claude about it.${props.isPullRequest ? " With Alt held, comment on it on GitHub." : ""}`}
                        title={`Note on this line · Ctrl+click: ask Claude${props.isPullRequest ? " · Alt+click: comment on GitHub" : ""}`}
                        data-why={refusal ?? undefined}
                        onClick={(event) => {
                            const hovered = getHoveredLine()
                            if (hovered) {
                                const line = hovered.lineNumber
                                // With the composer open, the + waits at the end of its lines. A click there
                                // keeps the lines and only says what the words are to be.
                                const isAtOpenRange = newNoteLines?.side === hovered.side && newNoteLines.end === line
                                const range = isAtOpenRange
                                    ? newNoteLines
                                    : { side: hovered.side, start: line, end: line }
                                if (wasTouch()) {
                                    setChoosing(range)
                                } else {
                                    startOn(range, modeOf(event))
                                }
                            }
                        }}
                    >
                        +
                    </button>
                )}
            />
            {dragged && dragged.end > dragged.start && <DragCount lines={dragged.end - dragged.start + 1} />}
        </>
    )
}
