/**
 * Reading a pull request from GitHub for its overview: where it stands, its checks and the conversation under
 * it. Approving one is here too.
 */

import type {
    CheckState,
    ConversationEntry,
    PullRequestCheck,
    PullRequestOverview,
    PullRequestReview,
} from "../../shared/pullRequest"

import { gh, readViewerLogin } from "./cli"

/** A check as GitHub's API gives it: a check run (the first group of fields) or a commit status (the second). */
export type RawCheck = {
    name?: string
    status?: string
    conclusion?: string | null
    startedAt?: string | null
    permalink?: string
    checkSuite?: { workflowRun: { workflow: { name: string } } | null } | null

    context?: string
    state?: string
    createdAt?: string
    targetUrl?: string | null
}

type RawComment = { author: { login: string } | null; body: string; createdAt: string; url: string }
type RawReview = { author: { login: string } | null; body: string; state: string; submittedAt: string | null }

type RawPullRequest = {
    number: number
    title: string
    url: string
    body: string
    author: { login: string }
    state: string
    isDraft: boolean
    baseRefName: string
    headRefName: string
    baseRefOid: string
    headRefOid: string
    commits: { oid: string }[]
    mergeable: string
    mergeStateStatus: string
    reviewDecision: string
    latestReviews: { author: { login: string } | null; state: string; submittedAt: string | null }[]
    reviewRequests: { login?: string; name?: string; slug?: string }[]
    comments: RawComment[]
    reviews: RawReview[]
    labels: { name: string; color: string; description: string | null }[]
}

const PULL_REQUEST_FIELDS = [
    "number",
    "title",
    "url",
    "body",
    "author",
    "state",
    "isDraft",
    "baseRefName",
    "headRefName",
    "baseRefOid",
    "headRefOid",
    "commits",
    "mergeable",
    "mergeStateStatus",
    "reviewDecision",
    "latestReviews",
    "reviewRequests",
    "comments",
    "reviews",
    "labels",
].join(",")

const REVIEW_STATES: Record<string, PullRequestReview["state"]> = {
    APPROVED: "approved",
    CHANGES_REQUESTED: "changesRequested",
    COMMENTED: "commented",
    DISMISSED: "dismissed",
    PENDING: "pending",
}

const REVIEW_DECISIONS: Record<string, PullRequestOverview["reviewDecision"]> = {
    APPROVED: "approved",
    CHANGES_REQUESTED: "changesRequested",
    REVIEW_REQUIRED: "reviewRequired",
}

/**
 * One check's state. GitHub reports checks in two shapes: a check run, with a status and, once it has finished,
 * a conclusion; and an older commit status, with a single state.
 */
export function checkStateOf(check: RawCheck): CheckState {
    const outcome = (check.conclusion || check.state || "").toUpperCase()
    const status = (check.status ?? "").toUpperCase()

    if (outcome === "SUCCESS") {
        return "passed"
    }
    if (outcome === "SKIPPED" || outcome === "NEUTRAL") {
        return "skipped"
    }
    if (["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"].includes(outcome)) {
        return "failed"
    }
    if (outcome === "" && status === "COMPLETED") {
        return "skipped"
    }

    return "pending"
}

/** When a check started, as GitHub's timestamp. A commit status has no start, only the time it was reported. */
function startOf(check: RawCheck): string {
    return check.startedAt ?? check.createdAt ?? ""
}

function workflowOf(check: RawCheck): string | null {
    return check.checkSuite?.workflowRun?.workflow.name ?? null
}

/**
 * Each check's latest run. GitHub's list for a pull request keeps the runs a newer one replaced: a run cancelled
 * by the next push, or the skipped run of a draft. Counting those would show a failure that is no longer there.
 */
export function latestChecks(checks: readonly RawCheck[]): RawCheck[] {
    const latestByName = new Map<string, RawCheck>()
    for (const check of checks) {
        const key = `${workflowOf(check) ?? ""}/${check.name ?? check.context ?? ""}`
        const known = latestByName.get(key)
        if (!known || startOf(check) >= startOf(known)) {
            latestByName.set(key, check)
        }
    }

    return [...latestByName.values()]
}

/**
 * What `gh pr view` leaves out, asked for apart from the rest:
 *
 * - Each check run's own page. The list `gh pr view` prints links an app's check to the repository instead.
 * - Which authors are bots. `gh pr view` gives a login and nothing more.
 * - Where the base branch is now. The base commit `gh pr view` gives is where it was at the last push.
 * - Whether GitHub takes an approval from the signed-in user: their access to the repository, whether it is
 *   archived, and whether the pull request's conversation is locked.
 */
const DETAILS_QUERY = `
    query ($owner: String!, $name: String!, $number: Int!) {
        repository(owner: $owner, name: $name) {
            viewerPermission
            isArchived
            pullRequest(number: $number) {
                locked
                baseRef { target { oid } }
                comments(last: 100) { nodes { author { __typename login } } }
                reviews(last: 100) { nodes { author { __typename login } } }
                commits(last: 1) {
                    nodes {
                        commit {
                            statusCheckRollup {
                                contexts(first: 100) {
                                    nodes {
                                        ... on CheckRun {
                                            name
                                            status
                                            conclusion
                                            startedAt
                                            permalink
                                            checkSuite { workflowRun { workflow { name } } }
                                        }
                                        ... on StatusContext {
                                            context
                                            state
                                            createdAt
                                            targetUrl
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
`

type RawAuthored = { author: { __typename: string; login: string } | null }

/** The signed-in user's access to a repository. Null when GitHub's command line is signed in as an app. */
type ViewerPermission = "ADMIN" | "MAINTAIN" | "WRITE" | "TRIAGE" | "READ" | null

/** The access that may still comment on a locked conversation. */
const WRITE_PERMISSIONS = new Set<ViewerPermission>(["ADMIN", "MAINTAIN", "WRITE"])

type RawDetailsAnswer = {
    data: {
        repository: {
            viewerPermission: ViewerPermission
            isArchived: boolean
            pullRequest: {
                locked: boolean
                baseRef: { target: { oid: string } | null } | null
                comments: { nodes: RawAuthored[] }
                reviews: { nodes: RawAuthored[] }
                commits: { nodes: { commit: { statusCheckRollup: { contexts: { nodes: RawCheck[] } } | null } }[] }
            }
        }
    }
}

async function readDetails(
    url: string,
): Promise<{ checks: PullRequestCheck[]; botLogins: Set<string>; baseTipSha: string | null; canApprove: boolean }> {
    const [, owner = "", name = "", , number = ""] = new URL(url).pathname.split("/")
    const output = await gh([
        "api",
        "graphql",
        "-f",
        `query=${DETAILS_QUERY}`,
        "-f",
        `owner=${owner}`,
        "-f",
        `name=${name}`,
        "-F",
        `number=${number}`,
    ])
    const { repository } = (JSON.parse(output) as RawDetailsAnswer).data
    const { pullRequest } = repository
    const rollup = pullRequest.commits.nodes[0]?.commit.statusCheckRollup

    const checks = latestChecks(rollup?.contexts.nodes ?? []).map((check) => ({
        name: check.name ?? check.context ?? "Check",
        workflow: workflowOf(check),
        state: checkStateOf(check),
        url: check.permalink ?? check.targetUrl ?? null,
    }))
    const authors = [...pullRequest.comments.nodes, ...pullRequest.reviews.nodes].map((entry) => entry.author)
    const botLogins = new Set(authors.flatMap((author) => (author?.__typename === "Bot" ? [author.login] : [])))

    // GitHub takes an approving review from anyone who can read the repository, though only one from someone
    // with write access counts toward the reviews it requires. An archived repository takes none, and a locked
    // conversation takes reviews and comments only from people with write access.
    const permission = repository.viewerPermission
    const canApprove =
        permission !== null && !repository.isArchived && (!pullRequest.locked || WRITE_PERMISSIONS.has(permission))

    return { checks, botLogins, baseTipSha: pullRequest.baseRef?.target?.oid ?? null, canApprove }
}

const VERDICTS: Record<string, ConversationEntry["verdict"]> = {
    APPROVED: "approved",
    CHANGES_REQUESTED: "changesRequested",
    COMMENTED: "commented",
    DISMISSED: "dismissed",
}

/**
 * The conversation under a pull request as GitHub's own page shows it: comments and reviews in one list, oldest
 * first. A review that only carries comments on lines of the diff, with nothing said in its own text, is left
 * out, and so is one that has not been submitted.
 */
export function conversationOf(
    comments: readonly RawComment[],
    reviews: readonly RawReview[],
    botLogins: ReadonlySet<string>,
): ConversationEntry[] {
    const fromComments = comments.map((comment) => ({
        author: comment.author?.login ?? "ghost",
        isBot: botLogins.has(comment.author?.login ?? ""),
        body: comment.body,
        createdAt: comment.createdAt,
        url: comment.url,
        verdict: null,
    }))

    const fromReviews = reviews.flatMap((review) => {
        const verdict = VERDICTS[review.state]
        const saysNothing = verdict === "commented" && review.body.trim() === ""
        if (!verdict || !review.submittedAt || saysNothing) {
            return []
        }

        return [
            {
                author: review.author?.login ?? "ghost",
                isBot: botLogins.has(review.author?.login ?? ""),
                body: review.body,
                createdAt: review.submittedAt,
                url: null,
                verdict,
            },
        ]
    })

    return [...fromComments, ...fromReviews].sort((left, right) => left.createdAt.localeCompare(right.createdAt))
}

/**
 * The pull request's review page in Linear, from the comment Linear's bot leaves on the pull request. The comment
 * can name the reviews of other pull requests too, those of a stack. Its own is the one it links with the
 * guide open.
 */
export function linearReviewUrlOf(comments: readonly RawComment[], botLogins: ReadonlySet<string>): string | null {
    for (const comment of comments) {
        if (!botLogins.has(comment.author?.login ?? "")) {
            continue
        }

        const own = /https:\/\/linear\.app\/[\w-]+\/review\/[\w-]+(?=\?openGuide=true)/.exec(comment.body)
        if (own) {
            return own[0]
        }
    }

    return null
}

/** `owner/name` from a pull request's URL. */
function repositoryOf(url: string): string {
    const [, owner = "", name = ""] = new URL(url).pathname.split("/")

    return `${owner}/${name}`
}

/** A pull request as read from GitHub, with the commits its head and its base branch are at there. */
export type PullRequestReading = {
    overview: PullRequestOverview
    headSha: string
    /**
     * The base commit GitHub records for the pull request: where its base branch was when it was last pushed to,
     * or when it was merged or closed.
     */
    baseSha: string
    /** The commit the base branch is at right now. Null once the branch is gone. */
    baseTipSha: string | null
    /** The pull request's oldest commit, or null when GitHub lists none. */
    firstCommitSha: string | null
}

/** Reads a pull request from GitHub. */
export async function readPullRequest(url: string): Promise<PullRequestReading> {
    const [output, { checks, botLogins, baseTipSha, canApprove }, viewer] = await Promise.all([
        gh(["pr", "view", url, "--json", PULL_REQUEST_FIELDS]),
        readDetails(url),
        readViewerLogin(),
    ])
    const raw = JSON.parse(output) as RawPullRequest
    const isOwn = raw.author.login === viewer

    const overview: PullRequestOverview = {
        number: raw.number,
        title: raw.title,
        url: raw.url,
        repository: repositoryOf(raw.url),
        linearReviewUrl: linearReviewUrlOf(raw.comments, botLogins),
        body: raw.body,
        author: raw.author.login,
        isOwn,
        isApprovedByViewer: raw.latestReviews.some(
            (review) => review.state === "APPROVED" && (isOwn || review.author?.login === viewer),
        ),
        canApprove,
        state: raw.state === "MERGED" ? "merged" : raw.state === "CLOSED" ? "closed" : "open",
        isDraft: raw.isDraft,
        baseBranch: raw.baseRefName,
        headBranch: raw.headRefName,
        isBehindBase: raw.mergeStateStatus === "BEHIND",
        hasConflicts: raw.mergeable === "CONFLICTING",
        reviewDecision: REVIEW_DECISIONS[raw.reviewDecision] ?? null,
        reviews: raw.latestReviews.map((review) => ({
            author: review.author?.login ?? "ghost",
            state: REVIEW_STATES[review.state] ?? "commented",
            submittedAt: review.submittedAt,
        })),
        requestedReviewers: raw.reviewRequests.map((request) => request.login ?? request.name ?? request.slug ?? ""),
        checks,
        conversation: conversationOf(raw.comments, raw.reviews, botLogins),
        labels: raw.labels.map((label) => ({
            name: label.name,
            color: label.color,
            description: label.description ?? "",
        })),
    }

    return {
        overview,
        headSha: raw.headRefOid,
        baseSha: raw.baseRefOid,
        baseTipSha,
        firstCommitSha: raw.commits[0]?.oid ?? null,
    }
}

/**
 * Approves a pull request as the signed-in user. GitHub does not let an author approve their own pull request,
 * so for one of the user's own this posts the `/approve` comment that the repository's bot acts on.
 */
export async function approvePullRequest(overview: PullRequestOverview): Promise<void> {
    if (!overview.canApprove) {
        throw new Error("GitHub doesn't take an approval of this pull request from you.")
    }

    if (overview.isOwn) {
        await gh(["pr", "comment", overview.url, "--body", "/approve"])
    } else {
        await gh(["pr", "review", overview.url, "--approve"])
    }
}
