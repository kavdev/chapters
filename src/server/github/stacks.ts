/**
 * Reading the GitHub stack a pull request is part of, and the pull requests another one is built on when it is
 * in no stack.
 */

import type { CheckState } from "../../shared/pullRequest"
import type { PullRequestStack, StackPullRequest } from "../../shared/stack"

import { CommandError } from "../git/run"

import { gh } from "./cli"

/**
 * A stack as GitHub's API lists it. Its pull requests are in order, the bottom one first, each in a short form
 * that has neither its title nor its address.
 */
export type RawStack = {
    number: number
    open: boolean
    base: { ref: string }
    pull_requests: {
        number: number
        state: string
        draft: boolean
        merged_at: string | null
        head: { ref: string }
    }[]
}

/** What a stack's listing leaves out about one of its pull requests. */
export type RawStackStatus = {
    number: number
    title: string
    url: string
    reviewDecision: string | null
    mergeable: string
    commits: { nodes: { commit: { statusCheckRollup: { state: string } | null } }[] }
}

/** GitHub's one word for all the checks of a commit, as a check's state. */
const ROLLUP_STATES: Record<string, CheckState> = {
    SUCCESS: "passed",
    FAILURE: "failed",
    ERROR: "failed",
    PENDING: "pending",
    EXPECTED: "pending",
}

/** A stack as GitHub has it. How far the reader's review of each pull request is gets added by the caller. */
export type StackReading = Omit<PullRequestStack, "pullRequests"> & {
    pullRequests: Omit<StackPullRequest, "review">[]
}

/**
 * Puts a stack's listing together with what was read about each of its pull requests. `repository` is
 * `owner/name`, for the address of a pull request that could not be read.
 */
export function stackOf(raw: RawStack, statuses: readonly RawStackStatus[], repository: string): StackReading {
    return {
        number: raw.number,
        baseBranch: raw.base.ref,
        pullRequests: raw.pull_requests.map((pullRequest) => {
            const status = statuses.find((candidate) => candidate.number === pullRequest.number)
            const rollup = status?.commits.nodes[0]?.commit.statusCheckRollup?.state ?? null
            const isOpen = pullRequest.merged_at === null && pullRequest.state === "open"

            return {
                number: pullRequest.number,
                title: status?.title ?? `Pull request #${pullRequest.number}`,
                url: status?.url ?? `https://github.com/${repository}/pull/${pullRequest.number}`,
                headBranch: pullRequest.head.ref,
                state: isOpen ? (pullRequest.draft ? "draft" : "open") : pullRequest.merged_at ? "merged" : "closed",
                isApproved: status?.reviewDecision === "APPROVED",
                hasChangesRequested: status?.reviewDecision === "CHANGES_REQUESTED",
                hasConflicts: status?.mergeable === "CONFLICTING",
                checks: rollup === null ? null : (ROLLUP_STATES[rollup] ?? "pending"),
            }
        }),
    }
}

const STACK_STATUS_FIELDS =
    "number title url reviewDecision mergeable commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }"

/**
 * The GitHub stack a pull request is part of, or null when it is in none. `repository` is `owner/name`.
 *
 * The stack's listing has each pull request's number, branch and state. Its title, and whether it is approved,
 * in conflict or green, is asked for all of them in one query.
 */
export async function readStack(repository: string, number: number): Promise<StackReading | null> {
    const [owner = "", name = ""] = repository.split("/")
    const listed = JSON.parse(await gh(["api", `repos/${owner}/${name}/stacks?pull_request=${number}`])) as RawStack[]
    // A pull request moved from one stack to another is still listed in the old one, which is closed.
    const raw = listed.find((stack) => stack.open) ?? listed[0]
    if (!raw) {
        return null
    }

    const numbers = raw.pull_requests.map((pullRequest) => pullRequest.number).filter(Number.isSafeInteger)
    const fields = numbers.map((each) => `p${each}: pullRequest(number: ${each}) { ${STACK_STATUS_FIELDS} }`)
    const query = `query ($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields.join(" ")} } }`
    const output = await gh(["api", "graphql", "-f", `query=${query}`, "-f", `owner=${owner}`, "-f", `name=${name}`])
    const answer = JSON.parse(output) as { data: { repository: Record<string, RawStackStatus | null> } }

    return stackOf(
        raw,
        Object.values(answer.data.repository).filter((status) => status !== null),
        repository,
    )
}

/**
 * The open pull request whose branch is `branch`, or null when there is none: the pull request another one is
 * built on when it is based on a branch and not on a GitHub stack. `repository` is `owner/name`.
 */
export async function readPullRequestOfBranch(
    repository: string,
    branch: string,
): Promise<Omit<StackPullRequest, "review"> | null> {
    const [owner = "", name = ""] = repository.split("/")
    const query = `query ($owner: String!, $name: String!, $branch: String!) { repository(owner: $owner, name: $name) { pullRequests(headRefName: $branch, states: OPEN, first: 1) { nodes { isDraft ${STACK_STATUS_FIELDS} } } } }`
    const output = await gh([
        "api",
        "graphql",
        "-f",
        `query=${query}`,
        "-f",
        `owner=${owner}`,
        "-f",
        `name=${name}`,
        "-f",
        `branch=${branch}`,
    ])
    const answer = JSON.parse(output) as {
        data: { repository: { pullRequests: { nodes: (RawStackStatus & { isDraft: boolean })[] } } }
    }
    const found = answer.data.repository.pullRequests.nodes[0]
    if (!found) {
        return null
    }

    const rollup = found.commits.nodes[0]?.commit.statusCheckRollup?.state ?? null

    return {
        number: found.number,
        title: found.title,
        url: found.url,
        headBranch: branch,
        state: found.isDraft ? "draft" : "open",
        isApproved: found.reviewDecision === "APPROVED",
        hasChangesRequested: found.reviewDecision === "CHANGES_REQUESTED",
        hasConflicts: found.mergeable === "CONFLICTING",
        checks: rollup === null ? null : (ROLLUP_STATES[rollup] ?? "pending"),
    }
}

/**
 * Pull requests of a repository by their numbers, as a stack's entries are drawn: where each stands and whether
 * it can land. A number that is no pull request is left out. `repository` is `owner/name`.
 */
export async function readPullRequestsByNumber(
    repository: string,
    numbers: readonly number[],
): Promise<Omit<StackPullRequest, "review">[]> {
    if (numbers.length === 0) {
        return []
    }

    const [owner = "", name = ""] = repository.split("/")
    const fields = numbers.map(
        (each) => `p${each}: pullRequest(number: ${each}) { state isDraft headRefName ${STACK_STATUS_FIELDS} }`,
    )
    const query = `query ($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { ${fields.join(" ")} } }`
    // A number that is an issue, or nothing, makes GitHub answer with an error beside what it did find.
    const output = await gh([
        "api",
        "graphql",
        "-f",
        `query=${query}`,
        "-f",
        `owner=${owner}`,
        "-f",
        `name=${name}`,
    ]).catch((error: unknown) => (error instanceof CommandError ? error.stdout : Promise.reject(error)))
    type Found = RawStackStatus & { state: string; isDraft: boolean; headRefName: string }
    const answer = JSON.parse(output || "{}") as { data?: { repository?: Record<string, Found | null> | null } }

    return Object.values(answer.data?.repository ?? {})
        .filter((found) => found !== null)
        .map((found) => {
            const rollup = found.commits.nodes[0]?.commit.statusCheckRollup?.state ?? null
            const state = found.state === "MERGED" ? "merged" : found.state === "CLOSED" ? "closed" : "open"

            return {
                number: found.number,
                title: found.title,
                url: found.url,
                headBranch: found.headRefName,
                state: state === "open" && found.isDraft ? "draft" : state,
                isApproved: found.reviewDecision === "APPROVED",
                hasChangesRequested: found.reviewDecision === "CHANGES_REQUESTED",
                hasConflicts: found.mergeable === "CONFLICTING",
                checks: rollup === null ? null : (ROLLUP_STATES[rollup] ?? "pending"),
            }
        })
}
