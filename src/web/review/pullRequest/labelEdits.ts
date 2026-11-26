import type { Label } from "../../../shared/label"

/** A change to the pull request's labels made from the page, named by the label it is about. */
export type LabelEdit =
    | { kind: "add"; name: string }
    | { kind: "remove"; name: string }
    /** A label of a group put on in place of the group's others, which are taken off. */
    | { kind: "change"; name: string; from: string[] }
    /** A label taken off and put back on, to run again the workflow that runs when it is added. */
    | { kind: "addAgain"; name: string }

/** An edit on its way to GitHub, with no reason yet, or one GitHub refused, with the reason it gave. */
export type LabelEditState = { edit: LabelEdit; reason: string | null }

/** A label as the overview shows it: as GitHub has it, being written, or refused. */
export type ShownLabel = {
    label: Label
    state: "on" | "writing" | "refused"
    edit: LabelEdit | null
    /** Whether GitHub's own list has the label, whatever the edit on it is doing. */
    isOnGitHub: boolean
}

/** The labels an edit touches: the one it is about and, for a change, those it takes off. */
export function namesOf(edit: LabelEdit): string[] {
    return edit.kind === "change" ? [edit.name, ...edit.from] : [edit.name]
}

/** What an edit asks of GitHub, as the labels to put on and those to take off. */
export function changeOf(edit: Exclude<LabelEdit, { kind: "addAgain" }>): { add: string[]; remove: string[] } {
    switch (edit.kind) {
        case "add":
            return { add: [edit.name], remove: [] }
        case "remove":
            return { add: [], remove: [edit.name] }
        case "change":
            return { add: [edit.name], remove: edit.from }
    }
}

/**
 * The pull request's labels as the overview shows them: GitHub's, with each edit drawn in. An edit being written
 * is shown as it will be, so a label being added is there already, and a group's label being changed is changed
 * in its place. One that GitHub refused leaves GitHub's labels as they are, and the label it would have put on
 * is shown after them.
 */
export function shownLabels(
    applied: readonly Label[],
    edits: readonly LabelEditState[],
    labelNamed: (name: string) => Label,
): ShownLabel[] {
    let shown: ShownLabel[] = applied.map((label) => ({ label, state: "on", edit: null, isOnGitHub: true }))

    for (const { edit, reason } of edits) {
        const state = reason === null ? "writing" : "refused"
        const isEdited = (each: ShownLabel) => each.label.name === edit.name
        const existing = shown.find(isEdited)

        if (edit.kind === "remove") {
            shown = shown.map((each) => (isEdited(each) ? { ...each, state, edit } : each))
            continue
        }

        const marked: ShownLabel = {
            label: existing?.label ?? labelNamed(edit.name),
            state,
            edit,
            isOnGitHub: existing !== undefined,
        }
        if (edit.kind === "change" && state === "writing") {
            // Every label before the first one the change touches stays, so that is where the new one goes.
            const place = shown.findIndex((each) => isEdited(each) || edit.from.includes(each.label.name))
            const kept = shown.filter((each) => !isEdited(each) && !edit.from.includes(each.label.name))
            shown = place < 0 ? [...kept, marked] : [...kept.slice(0, place), marked, ...kept.slice(place)]
            continue
        }

        shown = existing ? shown.map((each) => (isEdited(each) ? marked : each)) : [...shown, marked]
    }

    return shown
}

/** Whether a shown label counts as on: GitHub has it, or it is on its way there. */
export function isShownOn(shown: ShownLabel): boolean {
    if (shown.state === "writing" && shown.edit) {
        return shown.edit.kind !== "remove"
    }

    return shown.isOnGitHub
}

/** What a label being written is waiting on, for its tooltip. */
export function writingNote(edit: LabelEdit): string {
    switch (edit.kind) {
        case "add":
            return "Adding on GitHub…"
        case "remove":
            return "Removing on GitHub…"
        case "change":
            return `Changing from ${edit.from.join(", ")} on GitHub…`
        case "addAgain":
            return "Taking it off and adding it again on GitHub…"
    }
}
