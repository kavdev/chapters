/**
 * A repository's labels, and putting them on a pull request or taking them off.
 *
 * Each write adds or takes off the labels it names and nothing else, through GitHub's API for an issue's labels,
 * so a label someone else put on or took off in the meantime is left as they left it. That matters for a label a
 * workflow takes off by itself as it starts.
 */

import type { Label } from "../../shared/label"
import { CommandError } from "../git/run"

import { gh } from "./cli"

/** More labels than any repository here has. GitHub's command line asks for thirty unless told otherwise. */
const MOST_LABELS = 1000

type RawLabel = { name: string; color: string; description: string | null }

function labelOf(raw: RawLabel): Label {
    return { name: raw.name, color: raw.color, description: raw.description ?? "" }
}

/**
 * The repository's labels, in the order they were made, which is the order GitHub lists them in. GitHub's command
 * line reads them a hundred to a request.
 */
export async function readRepositoryLabels(repository: string): Promise<Label[]> {
    const output = await gh([
        "label",
        "list",
        "--repo",
        repository,
        "--limit",
        String(MOST_LABELS),
        "--json",
        "name,color,description",
    ])

    return (JSON.parse(output) as RawLabel[]).map(labelOf)
}

/** The labels on a pull request now, in one small request: a pull request has far fewer than the hundred it holds. */
export async function readPullRequestLabels(repository: string, number: number): Promise<Label[]> {
    const output = await gh(["api", `repos/${repository}/issues/${number}/labels?per_page=100`])

    return (JSON.parse(output) as RawLabel[]).map(labelOf)
}

/**
 * Puts labels on a pull request. One it already has stays as it is. GitHub makes a label the repository doesn't
 * have yet, so the names must be checked against the repository's labels first.
 */
export async function addLabels(repository: string, number: number, names: readonly string[]): Promise<void> {
    await gh([
        "api",
        "--method",
        "POST",
        `repos/${repository}/issues/${number}/labels`,
        ...names.flatMap((name) => ["-f", `labels[]=${name}`]),
    ])
}

/**
 * Takes a label off a pull request, and returns the labels GitHub answers that it has left. One that is already
 * off, which GitHub answers with "not found", is done, and gives no labels.
 */
export async function removeLabel(repository: string, number: number, name: string): Promise<Label[] | null> {
    try {
        const output = await gh([
            "api",
            "--method",
            "DELETE",
            `repos/${repository}/issues/${number}/labels/${encodeURIComponent(name)}`,
        ])

        return (JSON.parse(output) as RawLabel[]).map(labelOf)
    } catch (error) {
        if (error instanceof CommandError && /Label does not exist/i.test(`${error.stderr} ${error.stdout}`)) {
            return null
        }

        throw error
    }
}
