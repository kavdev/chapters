/**
 * GitHub's labels: those on a pull request, and those of its repository, with what the repository's workflows
 * do when one is added.
 */

import type { PullRequestCheck } from "./pullRequest"

/** A label as GitHub has it. Its color is six hex digits, without the `#`. */
export type Label = { name: string; color: string; description: string }

/** What the repository's workflows do with a label, as their files say. */
export type LabelWorkflows = {
    /** The workflow that adding the label runs, by its name. */
    starts: string
    /** That workflow's file, under `.github/workflows`. */
    file: string
    /** Whether that workflow takes the label off again as it runs, so that adding it is all there is to do. */
    takesItselfOff: boolean
    /** The workflows that look for the label while it is on, by their names. The one it starts can be among them. */
    readBy: string[]
}

/** A label of the repository, with what adding it starts. Null when no workflow runs on it being added. */
export type RepositoryLabel = Label & { workflows: LabelWorkflows | null }

/**
 * Labels whose names start alike, as `review: safe` and `review: not safe` do. They are one choice: picking one
 * takes the others off.
 */
export type LabelGroup = { prefix: string; labels: RepositoryLabel[] }

/**
 * The repository's labels as the picker shows them, each in one of these, in the repository's own order. A label
 * whose workflow takes it off again is in none: adding it is running the workflow, which is done from the list of
 * checks, and the picker is for labels that stay on.
 */
export type LabelArrangement = {
    groups: LabelGroup[]
    /** The labels that start a workflow when they are added, and stay on. */
    workflows: RepositoryLabel[]
    others: RepositoryLabel[]
}

const PREFIXED = /^(.+?):\s*(\S.*)$/

/** What comes before the colon of `review: safe`, or null for a name with none. */
export function prefixOf(name: string): string | null {
    return PREFIXED.exec(name)?.[1] ?? null
}

/** What comes after the colon of `review: safe`, or the whole name for a name with none. */
export function valueOf(name: string): string {
    return PREFIXED.exec(name)?.[2] ?? name
}

/**
 * Puts each label in its place: in a group when another label shares its prefix, else with the workflows when
 * adding it runs one, else with the others. A prefix only one label has is part of its name and nothing more.
 */
export function arrangeLabels(all: readonly RepositoryLabel[]): LabelArrangement {
    const labels = all.filter((label) => !label.workflows?.takesItselfOff)
    const byPrefix = new Map<string, RepositoryLabel[]>()
    for (const label of labels) {
        const prefix = prefixOf(label.name)
        if (prefix !== null) {
            byPrefix.set(prefix, [...(byPrefix.get(prefix) ?? []), label])
        }
    }

    const groups = [...byPrefix]
        .filter(([, members]) => members.length > 1)
        .map(([prefix, members]) => ({ prefix, labels: members }))
    const grouped = new Set(groups.flatMap((group) => group.labels.map((label) => label.name)))
    const ungrouped = labels.filter((label) => !grouped.has(label.name))

    return {
        groups,
        workflows: ungrouped.filter((label) => label.workflows !== null),
        others: ungrouped.filter((label) => label.workflows === null),
    }
}

/** "Backend tests", "Backend tests and Chromatic", "Backend tests, Chromatic and Deploy". */
function listOf(names: readonly string[]): string {
    return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "")
}

/** What adding a label that stays on sets going, in a line under its name: "Runs Full suite when added". */
export function describeWorkflows(workflows: LabelWorkflows): string {
    const others = workflows.readBy.filter((name) => name !== workflows.starts)
    if (others.length > 0) {
        return `Runs ${workflows.starts} when added, and ${listOf(others)} ${others.length > 1 ? "read" : "reads"} it while it's on`
    }
    if (workflows.readBy.includes(workflows.starts)) {
        return `Runs ${workflows.starts} when added, and on later pushes while it's on`
    }

    return `Runs ${workflows.starts} when added`
}

/**
 * The checks a label's workflow made on the pull request's last commit: those GitHub files under the workflow, and
 * one a workflow's script reports under the workflow's own name, which GitHub may file under no workflow.
 */
export function checksOf(workflows: LabelWorkflows, checks: readonly PullRequestCheck[]): PullRequestCheck[] {
    const name = workflows.starts.toLowerCase()

    return checks.filter((check) => check.workflow?.toLowerCase() === name || check.name.toLowerCase() === name)
}
