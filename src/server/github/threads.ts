/**
 * The review threads of a pull request and the comments under it: reading them, replying, resolving, posting a
 * new comment, and who can be mentioned in one.
 */

import { linesOfHunk, type Mentionable, type ReviewThread } from "../../shared/reviewThread"

import { CommandError } from "../git/run"

import { gh } from "./cli"

/** A review thread as GitHub has it, with what is needed to find its place in the review's chapters. */
export type ThreadReading = Omit<ReviewThread, "place"> & {
    /** The line GitHub puts the thread on now, or where it was when the thread is outdated. */
    line: number | null
    /** How many lines the thread is on. */
    size: number
    /** The lines of the thread's side that its first comment's diff hunk ends with, the commented line last. */
    lead: string[]
    /** The commit the thread was started on, which a rebase leaves behind. */
    commitSha: string | null
}

const THREADS_QUERY = `
    query ($owner: String!, $name: String!, $number: Int!) {
        repository(owner: $owner, name: $name) {
            pullRequest(number: $number) {
                url
                reviews(states: PENDING, first: 1) { totalCount }
                reviewThreads(first: 100) {
                    nodes {
                        id isResolved isOutdated path line originalLine startLine originalStartLine diffSide
                        viewerCanReply viewerCanResolve viewerCanUnresolve
                        resolvedBy { login }
                        comments(first: 50) {
                            nodes {
                                id body createdAt url diffHunk
                                author { login } pullRequestReview { state } originalCommit { oid }
                            }
                        }
                    }
                }
            }
        }
    }
`

type RawThread = {
    id: string
    isResolved: boolean
    isOutdated: boolean
    path: string
    line: number | null
    originalLine: number | null
    startLine: number | null
    originalStartLine: number | null
    diffSide: "LEFT" | "RIGHT"
    viewerCanReply: boolean
    viewerCanResolve: boolean
    viewerCanUnresolve: boolean
    resolvedBy: { login: string } | null
    comments: {
        nodes: {
            id: string
            body: string
            createdAt: string
            url: string
            diffHunk: string
            author: { login: string } | null
            pullRequestReview: { state: string } | null
            originalCommit?: { oid: string } | null
        }[]
    }
}

/** A thread as the rest of the server takes it. Kept apart from the reading so it can be tested. */
export function threadOf(raw: RawThread, pullRequestUrl: string): ThreadReading {
    const side = raw.diffSide === "LEFT" ? "deletions" : "additions"
    const line = raw.line ?? raw.originalLine
    const startLine = raw.startLine ?? raw.originalStartLine
    const size = line !== null && startLine !== null && startLine < line ? line - startLine + 1 : 1
    const lead = linesOfHunk(raw.comments.nodes[0]?.diffHunk ?? "", side)

    return {
        id: raw.id,
        path: raw.path,
        side,
        isResolved: raw.isResolved,
        resolvedBy: raw.resolvedBy?.login ?? null,
        isOutdated: raw.isOutdated,
        code: lead.slice(-size).join("\n"),
        canReply: raw.viewerCanReply,
        canResolve: raw.viewerCanResolve,
        canReopen: raw.viewerCanUnresolve,
        url: raw.comments.nodes[0]?.url ?? pullRequestUrl,
        comments: raw.comments.nodes.map((comment) => ({
            id: comment.id,
            author: comment.author?.login ?? "someone",
            body: comment.body,
            createdAt: comment.createdAt,
            url: comment.url,
            isPending: comment.pullRequestReview?.state === "PENDING",
        })),
        line,
        size,
        lead,
        commitSha: raw.comments.nodes[0]?.originalCommit?.oid ?? null,
    }
}

/** The review threads of a pull request as they are read together with what else decides what can be posted. */
export type ThreadsReading = {
    threads: ThreadReading[]
    /**
     * True when the signed-in user has started a review on GitHub and not submitted it. GitHub then keeps a reply
     * hidden inside that review, and refuses a new comment outright.
     */
    hasPendingReview: boolean
    /** The pull request's page on GitHub. */
    url: string
}

/** The review threads of a pull request: the comments on lines of its diff, resolved ones included. */
export async function readReviewThreads(repository: string, number: number): Promise<ThreadsReading> {
    const [owner = "", name = ""] = repository.split("/")
    const output = await gh([
        "api",
        "graphql",
        "-f",
        `query=${THREADS_QUERY}`,
        "-f",
        `owner=${owner}`,
        "-f",
        `name=${name}`,
        "-F",
        `number=${number}`,
    ])
    const answer = JSON.parse(output) as {
        data: {
            repository: {
                pullRequest: {
                    url: string
                    reviews: { totalCount: number }
                    reviewThreads: { nodes: RawThread[] }
                } | null
            }
        }
    }
    const pullRequest = answer.data.repository.pullRequest

    return {
        threads: pullRequest ? pullRequest.reviewThreads.nodes.map((raw) => threadOf(raw, pullRequest.url)) : [],
        hasPendingReview: (pullRequest?.reviews.totalCount ?? 0) > 0,
        url: pullRequest?.url ?? `https://github.com/${repository}/pull/${number}`,
    }
}

/** Adds a comment to a review thread on GitHub, as the signed-in user. Everyone on the pull request sees it. */
export async function replyToReviewThread(threadId: string, body: string): Promise<void> {
    const query =
        "mutation ($thread: ID!, $body: String!) { addPullRequestReviewThreadReply(input: { pullRequestReviewThreadId: $thread, body: $body }) { comment { id } } }"
    await gh(["api", "graphql", "-f", `query=${query}`, "-f", `thread=${threadId}`, "-f", `body=${body}`])
}

/** Resolves a review thread on GitHub, or reopens a resolved one, as the signed-in user. */
export async function setReviewThreadResolved(threadId: string, isResolved: boolean): Promise<void> {
    const mutation = isResolved ? "resolveReviewThread" : "unresolveReviewThread"
    const query = `mutation ($thread: ID!) { ${mutation}(input: { threadId: $thread }) { thread { id } } }`
    await gh(["api", "graphql", "-f", `query=${query}`, "-f", `thread=${threadId}`])
}

/** Whether GitHub refused something because the signed-in user has a review started and not submitted. */
export function isPendingReviewRefusal(output: string): boolean {
    return /one pending review per pull request/i.test(output)
}

/**
 * Posts a comment on lines of a pull request's diff, or on a whole file of it (`lines` null), as the signed-in
 * user. `commitId` is the commit the comment is made on, and the lines are numbered as GitHub numbers them: on
 * the new side as the file is at that commit, on the old side as it was before the pull request. Returns the
 * new comment's id.
 */
export async function createReviewComment(
    repository: string,
    number: number,
    comment: {
        commitId: string
        path: string
        lines: { side: "LEFT" | "RIGHT"; start: number; end: number } | null
        body: string
    },
): Promise<string> {
    const place = comment.lines
        ? [
              "-F",
              `line=${comment.lines.end}`,
              "-f",
              `side=${comment.lines.side}`,
              ...(comment.lines.start < comment.lines.end
                  ? ["-F", `start_line=${comment.lines.start}`, "-f", `start_side=${comment.lines.side}`]
                  : []),
          ]
        : ["-f", "subject_type=file"]

    const output = await gh([
        "api",
        `repos/${repository}/pulls/${number}/comments`,
        "-f",
        `body=${comment.body}`,
        "-f",
        `commit_id=${comment.commitId}`,
        "-f",
        `path=${comment.path}`,
        ...place,
    ])

    // The comment's id, as the list of threads names it.
    return (JSON.parse(output) as { node_id: string }).node_id
}

/**
 * Posts a comment under a pull request, in its conversation, as the signed-in user. Returns the new comment's
 * page on GitHub, which is what the conversation names it by.
 */
export async function createPullRequestComment(repository: string, number: number, body: string): Promise<string> {
    const output = await gh(["api", `repos/${repository}/issues/${number}/comments`, "-f", `body=${body}`])

    return (JSON.parse(output) as { html_url: string }).html_url
}

/** How many people and teams one reading of everyone mentionable asks for, which is the most GitHub gives. */
const MENTIONABLE_AT_ONCE = 100

/**
 * The people who can be mentioned in a repository and, when it belongs to an organization, its teams, with
 * their pictures. With `typed` it is the few whose login or name GitHub matches to that, and without it everyone,
 * up to a hundred of each: `isComplete` says whether that was all of them.
 */
export async function readMentionable(
    repository: string,
    typed: string | null,
): Promise<{ everyone: Mentionable[]; isComplete: boolean }> {
    const [owner = "", name = ""] = repository.split("/")
    const matching = typed === null ? "" : "query: $typed, "
    const people = typed === null ? MENTIONABLE_AT_ONCE : 8
    const teams = typed === null ? MENTIONABLE_AT_ONCE : 4
    const query = `query ($owner: String!, $name: String!${typed === null ? "" : ", $typed: String!"}) {
        repository(owner: $owner, name: $name) {
            mentionableUsers(${matching}first: ${people}) {
                pageInfo { hasNextPage }
                nodes { login name avatarUrl(size: 48) }
            }
        }
        organization(login: $owner) {
            teams(${matching}first: ${teams}) {
                pageInfo { hasNextPage }
                nodes { combinedSlug name avatarUrl(size: 48) }
            }
        }
    }`
    // A repository of a person has no organization, which GitHub reports as an error beside the people it found.
    const output = await gh([
        "api",
        "graphql",
        "-f",
        `query=${query}`,
        "-f",
        `owner=${owner}`,
        "-f",
        `name=${name}`,
        ...(typed === null ? [] : ["-f", `typed=${typed}`]),
    ]).catch((error: unknown) =>
        error instanceof CommandError && error.stdout ? error.stdout : Promise.reject(error),
    )
    type Page<Node> = { pageInfo: { hasNextPage: boolean }; nodes: Node[] }
    const answer = JSON.parse(output) as {
        data?: {
            repository?: {
                mentionableUsers: Page<{ login: string; name: string | null; avatarUrl: string | null }>
            } | null
            organization?: { teams: Page<{ combinedSlug: string; name: string; avatarUrl: string | null }> } | null
        }
    }
    const users = answer.data?.repository?.mentionableUsers
    const groups = answer.data?.organization?.teams

    return {
        everyone: [
            ...(users?.nodes ?? []).map((user) => ({
                handle: user.login,
                name: user.name && user.name !== user.login ? user.name : null,
                avatarUrl: user.avatarUrl,
                isTeam: false,
            })),
            ...(groups?.nodes ?? []).map((team) => ({
                handle: team.combinedSlug,
                name: team.name,
                avatarUrl: team.avatarUrl,
                isTeam: true,
            })),
        ],
        isComplete: !users?.pageInfo.hasNextPage && !groups?.pageInfo.hasNextPage,
    }
}
