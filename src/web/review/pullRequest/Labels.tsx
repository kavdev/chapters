import { useRef, type ReactNode } from "react"

import type { RepositoryLabel } from "../../../shared/label"
import { AddLabelIcon, CloseIcon } from "../../icons"
import { Spinner } from "../../Skeleton"
import ticketStyles from "../tickets/TicketChip.module.css"

import { LabelPicker } from "./LabelPicker"
import { writingNote, type LabelEdit, type ShownLabel } from "./labelEdits"
import styles from "./Labels.module.css"
import type { LabelEdits } from "./useLabelEdits"

/**
 * The pull request's labels, after the line that says who wants to merge what, and the button that opens the
 * picker (`Shift+L`). A label is the ticket chip with a dot in the label's own color, and pointing at it shows
 * its description and the × that takes it off.
 */
export function LabelList(props: {
    edits: LabelEdits
    /** The repository's labels, once GitHub has given them. */
    repositoryLabels: readonly RepositoryLabel[] | undefined
    /** Why the repository's labels could not be read, when they couldn't. */
    labelsError: string | null
    isPickerOpen: boolean
    onSetPickerOpen: (isOpen: boolean) => void
    /** Says the picker is about to be opened, so the repository's labels are read while the pointer gets there. */
    onWantPicker: () => void
}) {
    const { edits } = props
    const addButton = useRef<HTMLButtonElement>(null)

    return (
        <div className={styles.labels}>
            {edits.shown.map((shown) => (
                <LabelPill
                    key={shown.label.name}
                    shown={shown}
                    onRemove={() => void edits.run({ kind: "remove", name: shown.label.name })}
                />
            ))}
            <button
                ref={addButton}
                type="button"
                className={styles.addLabel}
                aria-haspopup="dialog"
                aria-expanded={props.isPickerOpen}
                aria-label="Add a label"
                title="Add a label (Shift+L)"
                onPointerEnter={props.onWantPicker}
                onFocus={props.onWantPicker}
                onClick={() => props.onSetPickerOpen(!props.isPickerOpen)}
            >
                <AddLabelIcon />
            </button>
            {props.isPickerOpen && (
                <LabelPicker
                    labels={props.repositoryLabels}
                    error={props.labelsError}
                    edits={edits}
                    anchor={addButton}
                    onClose={() => props.onSetPickerOpen(false)}
                />
            )}
        </div>
    )
}

/** One label. While it is being written it is faded, with a spinner, and its tooltip says what it waits on. */
function LabelPill(props: { shown: ShownLabel; onRemove: () => void }) {
    const { label, state, edit } = props.shown
    const title = state === "writing" && edit ? writingNote(edit) : label.description || undefined

    return (
        <span className={`${ticketStyles.chip} ${styles.pill}`} data-state={state} title={title}>
            <span className={ticketStyles.dot} style={{ background: `#${label.color}` }} />
            {label.name}
            {state === "writing" && <Spinner />}
            {state === "on" && (
                <button
                    type="button"
                    className={styles.remove}
                    aria-label={`Remove ${label.name}`}
                    title={`Remove ${label.name}`}
                    onClick={props.onRemove}
                >
                    <CloseIcon />
                </button>
            )}
        </span>
    )
}

/** What GitHub didn't do, after the label's name: "wasn't added". */
function refusedWords(edit: LabelEdit): ReactNode {
    switch (edit.kind) {
        case "add":
            return "wasn't added"
        case "remove":
            return "wasn't removed"
        case "change":
            return (
                <>
                    didn't replace <code>{edit.from.join(", ")}</code>
                </>
            )
        case "addAgain":
            return "wasn't added again"
    }
}

/**
 * What GitHub refused, each on its own line under the labels, so that nothing on their line moves when one
 * comes. The label it was about keeps a red edge until it is tried again or dismissed.
 */
export function LabelRefusals(props: { edits: LabelEdits }) {
    const refused = props.edits.edits.filter((each) => each.reason !== null)
    if (refused.length === 0) {
        return null
    }

    return (
        <div className={styles.refusals} role="alert">
            {refused.map(({ edit, reason }) => (
                <p key={`${edit.kind} ${edit.name}`}>
                    <code>{edit.name}</code> {refusedWords(edit)}: {reason}
                    <button type="button" className={styles.retry} onClick={() => void props.edits.run(edit)}>
                        Retry
                    </button>
                    <button type="button" className={styles.dismiss} onClick={() => props.edits.dismiss(edit)}>
                        Dismiss
                    </button>
                </p>
            ))}
        </div>
    )
}
