/**
 * What a repository's GitHub Actions workflows do with its labels, read from the workflow files themselves.
 *
 * The files are read as text, not run through a YAML parser: what matters are the expressions in them, and those
 * are text inside YAML strings either way. It finds the forms GitHub's own documentation uses, and a label the
 * workflows test some other way is taken for a label that starts nothing.
 */

import { basename } from "node:path"

import type { LabelWorkflows } from "../../shared/label"

export type WorkflowFile = { path: string; text: string }

/** `github.event.label.name == 'full suite'`, the test of a workflow that runs when a label is added. */
const ADDED_LABEL_TESTS = [
    /github\.event\.label\.name\s*==\s*(['"])([^'"\n]+)\1/g,
    /(['"])([^'"\n]+)\1\s*==\s*github\.event\.label\.name/g,
]

/** `contains(github.event.pull_request.labels.*.name, 'full suite')`, the test of a label that is on. */
const LABEL_ON_TEST = /contains\(\s*github\.event\.pull_request\.labels\.\*\.name\s*,\s*(['"])([^'"\n]+)\1\s*\)/g

/** A workflow's file without its whole-line comments, which often name the labels the workflow is about. */
function withoutComments(text: string): string {
    return text
        .split("\n")
        .filter((line) => !line.trimStart().startsWith("#"))
        .join("\n")
}

/** The workflow's own name, which is what GitHub shows its checks under. */
function workflowNameOf(text: string, path: string): string {
    const named = /^name:\s*(.+?)\s*$/m.exec(text)?.[1]

    return named ? named.replace(/^(['"])(.*)\1$/, "$2") : basename(path)
}

function namesMatching(text: string, patterns: readonly RegExp[]): Set<string> {
    const names = new Set<string>()
    for (const pattern of patterns) {
        for (const match of text.matchAll(pattern)) {
            if (match[2]) {
                names.add(match[2])
            }
        }
    }

    return names
}

function escapeForPattern(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/**
 * Whether a workflow takes a label off again: by deleting it through GitHub's API, through the GitHub CLI, or
 * from a script step.
 */
export function takesLabelOff(text: string, label: string): boolean {
    const quoted = `(['"]?)${escapeForPattern(label)}\\1`
    const isDeletedThroughApi =
        /\bDELETE\b/.test(text) &&
        (text.includes(`labels/${encodeURIComponent(label)}`) || text.includes(`labels/${label}`))

    return (
        isDeletedThroughApi ||
        new RegExp(`--remove-label[=\\s]+${quoted}`).test(text) ||
        new RegExp(`removeLabel\\([^)]*(['"])${escapeForPattern(label)}\\1`).test(text)
    )
}

/**
 * Each label the workflows run on, by its name: the workflow that adding it runs, whether that workflow takes
 * the label off again, and the workflows that look for it while it is on. A label no workflow runs on being
 * added is left out, even when some workflow looks for it.
 */
export function labelWorkflowsOf(files: readonly WorkflowFile[]): Map<string, LabelWorkflows> {
    const started = new Map<string, Omit<LabelWorkflows, "readBy">>()
    const readers = new Map<string, string[]>()

    for (const file of files) {
        const text = withoutComments(file.text)
        const workflow = workflowNameOf(text, file.path)

        // Only a workflow that runs on the `labeled` event sees a label being added.
        if (/\blabeled\b/.test(text)) {
            for (const label of namesMatching(text, ADDED_LABEL_TESTS)) {
                if (!started.has(label)) {
                    started.set(label, {
                        starts: workflow,
                        file: basename(file.path),
                        takesItselfOff: takesLabelOff(text, label),
                    })
                }
            }
        }

        for (const label of namesMatching(text, [LABEL_ON_TEST])) {
            const known = readers.get(label) ?? []
            if (!known.includes(workflow)) {
                readers.set(label, [...known, workflow])
            }
        }
    }

    return new Map(
        [...started].map(([label, workflows]) => [label, { ...workflows, readBy: readers.get(label) ?? [] }]),
    )
}
