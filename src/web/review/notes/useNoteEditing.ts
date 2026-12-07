import { useMutation, useQuery } from "@tanstack/react-query"
import { useEffect, useMemo, useRef, useState } from "react"

import type { CommitReference, Note, NoteLines } from "../../../shared/note"
import type { GuideEffort, GuideModel } from "../../../shared/review"
import { queryClient, trpc } from "../../api"

/** What a note is on within a commit: lines of a file, a whole file (`lines` null), or the commit (`path` null). */
export type NotePlace = { path: string | null; lines: NoteLines | null }

/**
 * What the words in the composer become: a note of the reader's own, a question to Claude, or a comment on
 * GitHub, which is posted there for everyone on the pull request.
 */
export type ComposerMode = "note" | "ask" | "github"

/** The composer that is open: on a new note or question at a place, or on an existing note. */
export type OpenComposer = {
    place: NotePlace
    editing: Note | null
    mode: ComposerMode
    text: string
    /** Why GitHub takes no comment on this place, when the composer was opened for one and it does not. */
    refusal?: string
    /** True while the box asks whether to discard its words, after Escape was pressed with words in it. */
    isAskingToDiscard?: boolean
}

/**
 * A comment on its way to GitHub. It is drawn where it was written from the moment it is sent, until the thread it
 * becomes has been read from GitHub. One GitHub refused stays, and says why.
 */
export type PostingComment = {
    key: number
    /** The commit it was written on: what the commit changes, and its SHA then. */
    changeKey: string
    sha: string
    place: NotePlace
    body: string
    createdAt: string
    /** Why GitHub did not take it. Null while it is on its way. */
    failure: string | null
    /** What GitHub's lists name it by once GitHub has taken it: a thread comment's id, or a comment's page. */
    posted: string | null
}

export type NoteEditing = ReturnType<typeof useNoteEditing>

export function isSamePlace(left: NotePlace | null, right: NotePlace | null): boolean {
    return (
        left?.path === right?.path &&
        left?.lines?.side === right?.lines?.side &&
        left?.lines?.start === right?.lines?.start &&
        left?.lines?.end === right?.lines?.end
    )
}

/**
 * Writing, changing and deleting the notes of one commit. At most one composer is open on a commit at a time.
 * Starting a note somewhere else moves it there with the words typed so far, so a click in the wrong place loses
 * nothing. A composer left open on a commit is there again when the reader comes back to the commit.
 *
 * A line can also be picked from the keyboard: it is then lit, and the keys that start a note or a question act
 * on it instead of on the file. It stays picked when the composer is closed without saving, so Escape first
 * closes the box and then lets go of the line.
 *
 * The hook knows the line the pointer is on, for picking that one. It only counts while the pointer was the last
 * thing the reader used: a pointer left lying on the diff says nothing once keys are being pressed.
 *
 * A comment on GitHub is not waited for. Its box closes when it is sent and the comment is drawn in its place at
 * once, marked as on its way, because GitHub takes a few seconds to list a new comment. If GitHub refuses it, the
 * comment stays where it is with the reason, and can be sent again, put back in a box, or dropped.
 */
export function useNoteEditing(
    reviewId: string,
    commit: CommitReference & { sha: string },
    /** Whether the review is of a pull request, which is what a comment on GitHub needs. */
    isPullRequest: boolean,
) {
    /** The open composer of each commit, by what the commit changes. */
    const [open, setOpen] = useState<Record<string, OpenComposer>>({})
    const composer = open[commit.changeKey] ?? null

    function setComposerOf(changeKey: string, next: OpenComposer | null): void {
        setOpen((current) => {
            const { [changeKey]: _closed, ...others } = current

            return next ? { ...others, [changeKey]: next } : others
        })
    }
    const setComposer = (next: OpenComposer | null): void => setComposerOf(commit.changeKey, next)

    /** The line the pointer is on, as the diff under it reports it. Not state: nothing is drawn from it. */
    const hovered = useRef<NotePlace | null>(null)
    /** When the pointer last moved, and when a key other than the one that picks was last pressed. */
    const lastUsed = useRef({ pointer: 0, keys: 0 })
    useEffect(() => {
        let place = ""
        // A page that scrolls under a pointer at rest reports a move too. Only a new place on screen is one.
        const onPointer = (event: PointerEvent): void => {
            const now = `${event.screenX},${event.screenY}`
            if (now !== place) {
                place = now
                lastUsed.current.pointer = performance.now()
            }
        }
        const onKey = (event: KeyboardEvent): void => {
            if (!["x", "X", "Control", "Shift", "Alt", "Meta"].includes(event.key)) {
                lastUsed.current.keys = performance.now()
            }
        }
        window.addEventListener("pointermove", onPointer)
        window.addEventListener("keydown", onKey, true)

        return () => {
            window.removeEventListener("pointermove", onPointer)
            window.removeEventListener("keydown", onKey, true)
        }
    }, [])
    /** The line picked from the keyboard on each commit, by what the commit changes. */
    const [picked, setPicked] = useState<Record<string, NotePlace>>({})
    const selection = picked[commit.changeKey] ?? null

    function setSelectionOf(changeKey: string, next: NotePlace | null): void {
        setPicked((current) => {
            const { [changeKey]: _dropped, ...others } = current

            return next ? { ...others, [changeKey]: next } : others
        })
    }

    const refresh = () => queryClient.invalidateQueries(trpc.notes.list.queryFilter({ reviewId }))
    /** Closes the composer the words came from, which may no longer be the commit on screen. */
    const whenSaved = (changeKey: string) => ({
        onSuccess: () => {
            setComposerOf(changeKey, null)
            // The line a note was written on from the keyboard is done with.
            setSelectionOf(changeKey, null)
            void refresh()
        },
    })

    const create = useMutation(trpc.notes.create.mutationOptions())
    const update = useMutation(trpc.notes.update.mutationOptions())
    const remove = useMutation(trpc.notes.remove.mutationOptions({ onSuccess: refresh }))
    const ask = useMutation(trpc.notes.ask.mutationOptions())
    const comment = useMutation(trpc.threads.comment.mutationOptions())
    const commentOnCommit = useMutation(trpc.threads.commentOnCommit.mutationOptions())

    /** The comments on their way to GitHub, and the ones it refused, of every commit. */
    const [posting, setPosting] = useState<PostingComment[]>([])
    const lastPostingKey = useRef(0)
    // What GitHub lists now, as the review screen keeps it fresh: these two only read what it has read.
    const listedThreads = useQuery(trpc.threads.list.queryOptions({ reviewId }, { enabled: false })).data
    const listedConversation = useQuery(trpc.pullRequest.overview.queryOptions({ reviewId }, { enabled: false })).data
    /**
     * This commit's comments that are still to be drawn as on their way. One that GitHub's lists already hold is
     * left out from the moment they do, so it is never drawn beside the thread it became.
     */
    const postingHere = useMemo(() => {
        const listed = new Set<string | null>([
            ...(listedThreads?.threads ?? []).flatMap((thread) => thread.comments.map((each) => each.id)),
            ...(listedConversation?.conversation ?? []).map((entry) => entry.url),
        ])

        return posting.filter(
            (each) => each.changeKey === commit.changeKey && !(each.posted !== null && listed.has(each.posted)),
        )
    }, [posting, commit.changeKey, listedThreads, listedConversation])
    const dropPosting = (key: number): void => setPosting((current) => current.filter((each) => each.key !== key))

    /**
     * Sends a comment to GitHub. It stays drawn until what it is now part of has been read from GitHub again, so
     * there is no moment with neither it nor its thread on the page.
     */
    function send(entry: PostingComment): void {
        const { path, lines } = entry.place
        const sent =
            path === null
                ? commentOnCommit.mutateAsync({ reviewId, sha: entry.sha, body: entry.body })
                : comment.mutateAsync({
                      reviewId,
                      comment: {
                          sha: entry.sha,
                          path,
                          lines: lines && { side: lines.side, start: lines.start, end: lines.end },
                          body: entry.body,
                      },
                  })

        sent.then(
            async ({ posted }) => {
                setPosting((current) => current.map((each) => (each.key === entry.key ? { ...each, posted } : each)))
                await Promise.all([
                    queryClient.invalidateQueries(trpc.threads.list.queryFilter({ reviewId })),
                    queryClient.invalidateQueries(trpc.pullRequest.overview.queryFilter({ reviewId })),
                ])
                dropPosting(entry.key)
            },
            (error: unknown) => {
                const failure = error instanceof Error ? error.message : String(error)
                setPosting((current) => current.map((each) => (each.key === entry.key ? { ...each, failure } : each)))
            },
        )
    }

    function clearErrors(): void {
        create.reset()
        update.reset()
        ask.reset()
    }

    return {
        composer,
        selection,

        /** Told by a diff which of its lines the pointer is on, or that it has left the one it was on. */
        setHovered(place: NotePlace | null): void {
            hovered.current = place
        },

        /** The line the pointer is on, when the pointer is what the reader used last. */
        hoveredLine(): NotePlace | null {
            return lastUsed.current.pointer > lastUsed.current.keys ? hovered.current : null
        },

        /** Picks a line, or lets go of the picked one. */
        pick(line: NotePlace | null): void {
            setSelectionOf(commit.changeKey, line)
        },

        /** This commit's comments on their way to GitHub, and the ones GitHub refused. */
        posting: postingHere,

        isSaving: create.isPending || update.isPending,
        isAsking: ask.isPending,
        error: create.error?.message ?? update.error?.message ?? ask.error?.message ?? null,

        /**
         * Opens the composer at a place, or moves the open one there. Words typed for a new note or question come
         * along, and without a mode it stays what it was.
         */
        start(place: NotePlace, mode?: ComposerMode, refusal?: string): void {
            // A comment on GitHub needs a pull request to be on.
            if (mode === "github" && !isPullRequest) {
                return
            }

            clearErrors()
            const carried = composer && !composer.editing ? composer : null
            setComposer({
                place,
                editing: null,
                mode: mode ?? carried?.mode ?? "note",
                text: carried?.text ?? "",
                refusal,
            })
            // A note started somewhere else, with the mouse, takes the place of the line picked from the keyboard.
            if (selection && !isSamePlace(selection, place)) {
                setSelectionOf(commit.changeKey, null)
            }
        },

        edit(note: Note): void {
            clearErrors()
            setComposer({
                place: { path: note.path, lines: note.lines },
                editing: note,
                mode: "note",
                text: note.body,
            })
        },

        setText(text: string): void {
            if (composer) {
                setComposer({ ...composer, text, isAskingToDiscard: false })
            }
        },

        cancel(): void {
            setComposer(null)
        },

        /**
         * What Escape does to the box. An empty box, or a note being changed that is as it was, closes. One with
         * words that would be lost asks first, in place: Escape is too easy to press by mistake to throw a
         * paragraph away.
         */
        dismiss(): void {
            const typed = composer?.text.trim() ?? ""
            if (!composer || typed === "" || typed === composer.editing?.body.trim()) {
                setComposer(null)
            } else {
                setComposer({ ...composer, isAskingToDiscard: !composer.isAskingToDiscard })
            }
        },

        /** Answers the question with no: the words stay in the box. */
        keep(): void {
            if (composer) {
                setComposer({ ...composer, isAskingToDiscard: false })
            }
        },

        /**
         * Saves the words in the composer: as a new note, or over the note being changed. With `claude`, a new
         * note is replied to by that model as soon as it is saved.
         */
        save(claude: { model: GuideModel; effort: GuideEffort } | null = null): void {
            const body = composer?.text.trim() ?? ""
            if (!composer || body === "") {
                return
            }
            if (composer.editing) {
                update.mutate({ noteId: composer.editing.id, body }, whenSaved(commit.changeKey))
            } else {
                const draft = { commit, ...composer.place, body }
                create.mutate({ reviewId, draft, claude }, whenSaved(commit.changeKey))
            }
        },

        /** Asks Claude the words in the composer as a question about the place it is open on. */
        ask(model: GuideModel, effort: GuideEffort): void {
            const question = composer?.text.trim() ?? ""
            if (composer && !composer.editing && question !== "") {
                const draft = { commit, ...composer.place, body: "" }
                ask.mutate({ reviewId, noteId: null, draft, question, model, effort }, whenSaved(commit.changeKey))
            }
        },

        /**
         * Posts the words in the composer on GitHub, as a comment on the place it is open on: lines of a file,
         * a whole file, or the commit, which goes under the pull request with a line that names the commit. The
         * box closes at once and the comment is drawn in its place while it is on its way.
         */
        post(): void {
            const body = composer?.text.trim() ?? ""
            if (!composer || composer.editing || body === "") {
                return
            }

            lastPostingKey.current += 1
            const entry: PostingComment = {
                key: lastPostingKey.current,
                changeKey: commit.changeKey,
                sha: commit.sha,
                place: composer.place,
                body,
                createdAt: new Date().toISOString(),
                failure: null,
                posted: null,
            }
            setPosting((current) => [...current, entry])
            setComposer(null)
            setSelectionOf(commit.changeKey, null)
            send(entry)
        },

        /** Sends a comment GitHub refused once more, as it is. */
        postAgain(entry: PostingComment): void {
            setPosting((current) =>
                current.map((each) => (each.key === entry.key ? { ...each, failure: null } : each)),
            )
            send(entry)
        },

        /** Puts a comment GitHub refused back in a box where it was written, to change its words. */
        rewritePosting(entry: PostingComment): void {
            clearErrors()
            dropPosting(entry.key)
            setComposerOf(entry.changeKey, { place: entry.place, editing: null, mode: "github", text: entry.body })
        },

        dropPosting(entry: PostingComment): void {
            dropPosting(entry.key)
        },

        remove(note: Note): void {
            remove.mutate({ noteIds: [note.id] })
        },
    }
}
