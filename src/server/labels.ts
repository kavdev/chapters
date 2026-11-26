/**
 * The labels of a review's pull request: the repository's labels to pick from, each with what adding it starts,
 * and the writes that put labels on and take them off, as the signed-in user.
 */

import type { Label, LabelWorkflows, RepositoryLabel } from "../shared/label"

import { readFileAtRevision } from "./git/changes"
import { CommandError, runGit } from "./git/run"
import { addLabels, readPullRequestLabels, readRepositoryLabels, removeLabel } from "./github/labels"
import { labelWorkflowsOf, type WorkflowFile } from "./github/workflows"
import { keep, type Kept } from "./keep"
import type { ReviewService } from "./reviews"

/** How long a repository's labels are reused. They change rarely, and one made on GitHub shows within this. */
const LABELS_FRESH_MILLISECONDS = 10 * 60_000

/**
 * How fresh a page can ask for them to be, when the reader opens the picker and wants a label just made or
 * renamed on GitHub. Labels read within this are reused however often it is asked, so GitHub is asked for them
 * at most once a minute for each repository.
 */
const LABELS_FRESHEST_MILLISECONDS = 60_000

/** How many readings of workflow files are kept, one for each version of the folder they were read from. */
const WORKFLOW_READINGS_KEPT = 20

/** A change to a pull request's labels: the labels to put on, and those to take off. */
export type LabelChange = { add: string[]; remove: string[] }

export type LabelService = ReturnType<typeof createLabelService>

/** The workflow files in a version of the `.github/workflows` folder, named by the folder's tree. */
async function readWorkflowFiles(gitDirectory: string, tree: string): Promise<WorkflowFile[]> {
    const listing = await runGit(gitDirectory, ["ls-tree", "--name-only", tree])
    const paths = listing.split("\n").filter((path) => /\.ya?ml$/.test(path))

    return Promise.all(
        paths.map(async (path) => ({ path, text: (await readFileAtRevision(gitDirectory, tree, path)) ?? "" })),
    )
}

/** A refusal in GitHub's own words, without the command that was run, since the page shows it to the reader. */
function inGitHubsWords(error: unknown): unknown {
    if (error instanceof CommandError) {
        return new Error(error.stderr.trim().replace(/^gh: /, "") || "GitHub's command line failed.")
    }

    return error
}

export function createLabelService(reviews: ReviewService) {
    const repositoryLabels = new Map<string, Kept<Label[]>>()
    const workflowReadings = new Map<string, Promise<Map<string, LabelWorkflows>>>()

    async function requirePullRequest(reviewId: string): Promise<{ repository: string; number: number }> {
        const place = await reviews.pullRequestPlace(reviewId)
        if (!place) {
            throw new Error("This review is not of a pull request.")
        }

        return place
    }

    /** The repository's labels, read again when the reading kept is older than `maxAge`. */
    function labelsOf(repository: string, maxAge = LABELS_FRESH_MILLISECONDS): Promise<Label[]> {
        const freshFor = Math.min(Math.max(maxAge, LABELS_FRESHEST_MILLISECONDS), LABELS_FRESH_MILLISECONDS)

        return keep(repositoryLabels, repository, freshFor, () => readRepositoryLabels(repository))
    }

    /**
     * What the workflows do with each label, read from their files at the review's base. GitHub runs a pull
     * request's workflows from its base branch and its head merged, and the base is where they are kept.
     */
    async function workflowsOf(reviewId: string): Promise<Map<string, LabelWorkflows>> {
        const [gitDirectory, baseSha] = await Promise.all([reviews.repositoryKey(reviewId), reviews.baseSha(reviewId)])
        if (!baseSha) {
            return new Map()
        }

        // The folder is the same tree from one commit of the base to the next until a workflow changes, so its
        // files are read once for each version of it, and asking costs one git command.
        const folder = await runGit(gitDirectory, ["rev-parse", "--verify", "--quiet", `${baseSha}:.github/workflows`])
        const tree = folder.trim()
        const key = `${gitDirectory}\0${tree}`
        const known = workflowReadings.get(key)
        if (known) {
            return known
        }

        const reading = readWorkflowFiles(gitDirectory, tree).then(labelWorkflowsOf)
        reading.catch(() => workflowReadings.delete(key))
        workflowReadings.set(key, reading)
        // The oldest reading goes first: it is of a version of the workflows the base has moved on from.
        const oldest = workflowReadings.keys().next().value
        if (workflowReadings.size > WORKFLOW_READINGS_KEPT && oldest !== undefined) {
            workflowReadings.delete(oldest)
        }

        return reading
    }

    /**
     * Puts labels on and takes others off, and returns the labels the pull request has then. Those put on go
     * first, so a change from one label of a group to another that GitHub refuses halfway leaves the pull request
     * with both rather than with neither.
     *
     * What it has then is what GitHub answered the last removal with. A change that ends with labels put on reads
     * them in one small request, since GitHub's documentation doesn't say whether it answers an addition with every
     * label or only the ones added. Either way the pull request itself is not read again: that is two large
     * queries and a fetch, for one label.
     */
    async function edit(reviewId: string, change: LabelChange): Promise<Label[]> {
        const place = await requirePullRequest(reviewId)

        if (change.add.length > 0) {
            // GitHub would make a label it doesn't have. Only the repository's own labels are put on, read anew
            // when one is missing, in case it was only just made on GitHub.
            const isUnknown = (labels: readonly Label[]) => (name: string) =>
                !labels.some((label) => label.name === name)
            if (change.add.some(isUnknown(await labelsOf(place.repository)))) {
                repositoryLabels.delete(place.repository)
            }
            const unknown = change.add.filter(isUnknown(await labelsOf(place.repository)))
            if (unknown.length > 0) {
                throw new Error(`The repository has no label named ${unknown.map((name) => `"${name}"`).join(", ")}.`)
            }
        }

        try {
            if (change.add.length > 0) {
                await addLabels(place.repository, place.number, change.add)
            }
            let labels: Label[] | null = null
            for (const name of change.remove) {
                labels = (await removeLabel(place.repository, place.number, name)) ?? labels
            }
            labels ??= await readPullRequestLabels(place.repository, place.number)
            reviews.keepPullRequestLabels(reviewId, labels)

            return labels
        } catch (error) {
            // What GitHub has now is not known, so the pull request is read anew the next time it is asked for.
            reviews.forgetPullRequest(reviewId)
            throw inGitHubsWords(error)
        }
    }

    return {
        /**
         * The repository's labels, each with what its workflows do when it is added. With `maxAge`, a reading kept
         * for longer is replaced by a new one, though never one less than a minute old.
         */
        async forReview(reviewId: string, maxAge?: number): Promise<RepositoryLabel[]> {
            const place = await requirePullRequest(reviewId)
            const [labels, workflows] = await Promise.all([
                labelsOf(place.repository, maxAge),
                // Without the workflows every label is a plain one, which is still worth showing.
                workflowsOf(reviewId).catch(() => new Map<string, LabelWorkflows>()),
            ])

            return labels.map((label) => ({ ...label, workflows: workflows.get(label.name) ?? null }))
        },

        edit,

        /**
         * Takes a label off and puts it back on. A workflow that runs when the label is added runs only on it being
         * added, so this is how it is run again while the label is on.
         */
        async addAgain(reviewId: string, name: string): Promise<Label[]> {
            await edit(reviewId, { add: [], remove: [name] })

            return edit(reviewId, { add: [name], remove: [] })
        },
    }
}
