/** What a question to Claude can look up on GitHub: a pull request or an issue, written out as Markdown. */

import { gh } from "./cli"
import { checkStateOf, latestChecks, type RawCheck } from "./pullRequest"

type RawLookupComment = { author?: { login?: string } | null; body?: string; createdAt?: string; state?: string }

function describeComments(heading: string, comments: readonly RawLookupComment[]): string[] {
    const written = comments.filter((comment) => (comment.body ?? "").trim() !== "" || comment.state)
    if (written.length === 0) {
        return []
    }

    const entries = written.map((comment) => {
        const verdict = comment.state && comment.state !== "COMMENTED" ? ` (${comment.state.toLowerCase()})` : ""
        const when = (comment.createdAt ?? "").slice(0, 10)

        return `### ${comment.author?.login ?? "someone"}${verdict}, ${when}\n\n${(comment.body ?? "").trim()}`
    })

    return [`## ${heading}\n\n${entries.join("\n\n")}`]
}

/**
 * A pull request as Markdown, for Claude to read while it answers a question: what it is, where it stands, its
 * description, its checks, the conversation under it and the comments on lines of its diff.
 */
export async function describePullRequest(repository: string, number: number): Promise<string> {
    const fields =
        "number,title,url,state,isDraft,author,baseRefName,headRefName,body,labels,reviewDecision,comments,reviews,statusCheckRollup"
    const [viewed, lineComments] = await Promise.all([
        gh(["pr", "view", String(number), "--repo", repository, "--json", fields]),
        gh(["api", `repos/${repository}/pulls/${number}/comments`, "--paginate"]).catch(() => "[]"),
    ])
    const pullRequest = JSON.parse(viewed) as {
        number: number
        title: string
        url: string
        state: string
        isDraft: boolean
        author: { login: string } | null
        baseRefName: string
        headRefName: string
        body: string
        labels: { name: string }[]
        reviewDecision: string
        comments: RawLookupComment[]
        reviews: (RawLookupComment & { submittedAt?: string })[]
        statusCheckRollup: RawCheck[]
    }
    const onLines = JSON.parse(lineComments) as {
        path: string
        line: number | null
        original_line: number | null
        user: { login: string } | null
        body: string
        created_at: string
    }[]

    const facts = [
        `State: ${pullRequest.isDraft ? "draft" : pullRequest.state.toLowerCase()}`,
        `Author: ${pullRequest.author?.login ?? "unknown"}`,
        `Branches: ${pullRequest.headRefName} into ${pullRequest.baseRefName}`,
        ...(pullRequest.reviewDecision ? [`Review decision: ${pullRequest.reviewDecision.toLowerCase()}`] : []),
        ...(pullRequest.labels.length > 0
            ? [`Labels: ${pullRequest.labels.map((label) => label.name).join(", ")}`]
            : []),
        `Link: ${pullRequest.url}`,
    ]
    const checks = latestChecks(pullRequest.statusCheckRollup).map(
        (check) => `- ${check.name ?? check.context ?? "check"}: ${checkStateOf(check)}`,
    )

    const sections = [
        `# #${pullRequest.number} ${pullRequest.title}`,
        facts.join("\n"),
        `## Description\n\n${pullRequest.body.trim() || "(none)"}`,
        ...(checks.length > 0 ? [`## Checks\n\n${checks.join("\n")}`] : []),
        ...describeComments("Conversation", pullRequest.comments),
        ...describeComments(
            "Reviews",
            pullRequest.reviews.map((review) => ({ ...review, createdAt: review.submittedAt })),
        ),
    ]
    if (onLines.length > 0) {
        const entries = onLines.map((comment) => {
            const line = comment.line ?? comment.original_line
            const place = line ? `${comment.path}:${line}` : comment.path

            return `### ${comment.user?.login ?? "someone"} on \`${place}\`, ${comment.created_at.slice(0, 10)}\n\n${comment.body.trim()}`
        })
        sections.push(`## Comments on lines\n\n${entries.join("\n\n")}`)
    }

    return `${sections.join("\n\n")}\n`
}

/** An issue of the repository on GitHub as Markdown, with the comments under it. */
export async function describeIssue(repository: string, number: number): Promise<string> {
    const viewed = await gh([
        "issue",
        "view",
        String(number),
        "--repo",
        repository,
        "--json",
        "number,title,url,state,author,body,labels,comments",
    ])
    const issue = JSON.parse(viewed) as {
        number: number
        title: string
        url: string
        state: string
        author: { login: string } | null
        body: string
        labels: { name: string }[]
        comments: RawLookupComment[]
    }
    const facts = [
        `State: ${issue.state.toLowerCase()}`,
        `Author: ${issue.author?.login ?? "unknown"}`,
        ...(issue.labels.length > 0 ? [`Labels: ${issue.labels.map((label) => label.name).join(", ")}`] : []),
        `Link: ${issue.url}`,
    ]

    return `${[
        `# #${issue.number} ${issue.title}`,
        facts.join("\n"),
        `## Description\n\n${issue.body.trim() || "(none)"}`,
        ...describeComments("Comments", issue.comments),
    ].join("\n\n")}\n`
}
