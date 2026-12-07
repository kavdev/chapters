import { useMutation } from "@tanstack/react-query"
import { useRef, useState } from "react"

import { CHANGE_MODE_NAMES, CHANGE_MODES } from "../../../shared/change"
import { noteSummary, threadState, type Note } from "../../../shared/note"
import type { Settings } from "../../../shared/review"
import { queryClient, trpc } from "../../api"
import { Dialog, DialogFooter, DialogHeader, DialogTitle } from "../../Dialog"
import { count } from "../../format"
import { CheckIcon } from "../../icons"
import { Keys } from "../../Keys"
// The frame of the dialog that writes guides: a list that scrolls between a heading and the buttons.
import guideStyles from "../guides/GuideDialog.module.css"
import { ModelPicker } from "../guides/ModelPicker"
import { shortPlace } from "../notes/NoteWalkBar"
import { decisionOf } from "../notes/noteThreads"

import styles from "./ChangesDialog.module.css"

type ChangesDialogProps = {
    reviewId: string
    /** The notes Claude can act on, in the order they sit in the review. */
    notes: readonly Note[]
    /** Each chapter's number, by what its commit changes. */
    chapterNumbers: ReadonlyMap<string, number>
    /** Holds the model, the effort and the way a fix lands that were used last, which the dialog opens on. */
    settings: Settings
    /** True while changes Claude made before are there and not pushed. These are made on top of them. */
    hasEarlierChanges: boolean
    /** True for a review of a pull request, whose branch a push goes to. */
    isPullRequest: boolean
    onClose: () => void
}

/** Whether a note starts ticked: a reply that never came may be the one the reader wanted before deciding. */
function startsTicked(note: Note): boolean {
    return threadState(note) === "decided"
}

/**
 * Asks before Claude makes the changes the notes ask for, because it spends usage and takes minutes. It says
 * where Claude works and what it cannot do, lists the notes with what was decided under each, and lets the way a
 * fix lands and the model be picked, opening on the ones used last.
 *
 * - A note the reader decided on starts ticked. One whose reply from Claude never came starts unticked.
 * - The list of notes is the only part that scrolls.
 * - It closes once Claude has started. If Claude could not be started, it stays and says why.
 */
export function ChangesDialog(props: ChangesDialogProps) {
    const { reviewId, notes } = props
    const dialog = useRef<HTMLDialogElement>(null)
    const [model, setModel] = useState(props.settings.changeModel)
    const [effort, setEffort] = useState(props.settings.changeEffort)
    const [mode, setMode] = useState(props.settings.changeMode)
    const [chosen, setChosen] = useState<ReadonlySet<string>>(
        () => new Set(notes.filter(startsTicked).map((note) => note.id)),
    )
    const selected = notes.filter((note) => chosen.has(note.id))
    const begin = useMutation(
        trpc.changes.start.mutationOptions({
            onSuccess: () => {
                void queryClient.invalidateQueries(trpc.changes.state.queryFilter({ reviewId }))
                // The server keeps what was picked, for the next time the dialog opens.
                void queryClient.invalidateQueries(trpc.settings.pathFilter())
                dialog.current?.close()
            },
        }),
    )

    function toggle(noteId: string): void {
        setChosen((current) => {
            const next = new Set(current)
            if (!next.delete(noteId)) {
                next.add(noteId)
            }

            return next
        })
    }

    function start(): void {
        if (selected.length === 0 || begin.isPending) {
            return
        }

        begin.mutate({ reviewId, request: { noteIds: selected.map((note) => note.id), mode }, model, effort })
    }

    return (
        <Dialog
            ref={dialog}
            className={`${guideStyles.dialog} ${styles.dialog}`}
            onClose={props.onClose}
            onKeyDown={(event) => {
                // Ctrl+Enter starts from anywhere in the dialog, as it does in the dialog that writes guides.
                if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault()
                    start()
                }
            }}
        >
            <DialogHeader>
                <DialogTitle>Make the changes</DialogTitle>
            </DialogHeader>

            <ul className={styles.about}>
                <li>Claude Code makes what the ticked notes ask for, in a checkout of the branch that is its own.</li>
                <li>It can read, change and run anything there. It cannot push, and it writes to no tracker.</li>
                <li>
                    You read its commits here first.{" "}
                    {props.isPullRequest
                        ? "Nothing reaches GitHub until you push them."
                        : "Your branch stays where it is until you move it."}
                </li>
            </ul>

            <div className={guideStyles.listHeader}>
                <span className={guideStyles.legend}>Notes</span>
                <button type="button" onClick={() => setChosen(new Set(notes.map((note) => note.id)))}>
                    All
                </button>
                <button type="button" onClick={() => setChosen(new Set())}>
                    None
                </button>
            </div>
            <ul className={guideStyles.chapters}>
                {notes.map((note) => {
                    const isChecked = chosen.has(note.id)
                    const decision = decisionOf(note)

                    return (
                        <li key={note.id}>
                            <label className={`${guideStyles.chapter} ${isChecked ? guideStyles.selected : ""}`}>
                                <input type="checkbox" checked={isChecked} onChange={() => toggle(note.id)} />
                                <span className={guideStyles.chapterText}>
                                    <span className={styles.place}>
                                        chapter {props.chapterNumbers.get(note.commit.changeKey) ?? 0} ·{" "}
                                        {shortPlace(note)}
                                    </span>
                                    <span className={styles.words}>{noteSummary(note)}</span>
                                    {threadState(note) === "failed" ? (
                                        <span className={styles.under}>No reply came from Claude.</span>
                                    ) : (
                                        decision && (
                                            <span className={`${styles.under} ${styles.decision}`}>
                                                <CheckIcon />
                                                <span>{decision}</span>
                                            </span>
                                        )
                                    )}
                                </span>
                            </label>
                        </li>
                    )
                })}
            </ul>

            <fieldset className={styles.modes}>
                <legend className={guideStyles.legend}>How a fix lands</legend>
                {CHANGE_MODE_NAMES.map((name) => (
                    <label key={name} className={`${styles.mode} ${name === mode ? styles.selected : ""}`}>
                        <input type="radio" name="changeMode" checked={name === mode} onChange={() => setMode(name)} />
                        <span>
                            <span className={styles.modeLabel}>{CHANGE_MODES[name].label}</span>
                            <span className={styles.modeDetail}>{CHANGE_MODES[name].detail}</span>
                        </span>
                    </label>
                ))}
            </fieldset>

            <p className={guideStyles.cost}>
                {props.hasEarlierChanges && "The changes Claude made before stay, and these go on top of them. "}
                It runs the checks that cover what it changes, so this takes minutes and spends usage.
            </p>
            {begin.error && (
                <p className={styles.failure} role="alert">
                    Claude was not started. {begin.error.message}
                </p>
            )}

            <DialogFooter>
                <ModelPicker
                    model={model}
                    effort={effort}
                    title="The model that makes the changes, and how hard it thinks"
                    onChange={(pickedModel, pickedEffort) => {
                        setModel(pickedModel)
                        setEffort(pickedEffort)
                    }}
                />
                <span className={guideStyles.spacer} />
                <button type="button" className={guideStyles.cancel} onClick={() => dialog.current?.close()}>
                    Cancel
                </button>
                <button
                    type="button"
                    className={guideStyles.confirm}
                    autoFocus
                    disabled={selected.length === 0 || begin.isPending}
                    onClick={start}
                >
                    Make the changes for {count(selected.length, "note", "notes")} <Keys>Ctrl ↵</Keys>
                </button>
            </DialogFooter>
        </Dialog>
    )
}
