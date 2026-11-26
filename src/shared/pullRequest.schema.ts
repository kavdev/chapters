/**
 * The schemas of a pull request as GitHub has it, and the types inferred from them. The page takes the types from
 * `./pullRequest` and never imports this file, which keeps zod out of what it loads.
 */
import { z } from "zod"

export const checkStateSchema = z.enum(["passed", "failed", "pending", "skipped"])
export type CheckState = z.infer<typeof checkStateSchema>

const pullRequestCheckSchema = z.object({
    name: z.string(),
    /** The workflow the check belongs to, when GitHub names one. */
    workflow: z.string().nullable(),
    state: checkStateSchema,
    url: z.string().nullable(),
})
export type PullRequestCheck = z.infer<typeof pullRequestCheckSchema>

const pullRequestReviewSchema = z.object({
    author: z.string(),
    state: z.enum(["approved", "changesRequested", "commented", "dismissed", "pending"]),
    submittedAt: z.string().nullable(),
})
export type PullRequestReview = z.infer<typeof pullRequestReviewSchema>

/** One entry of the conversation under a pull request: a comment, or a review with its verdict. */
const conversationEntrySchema = z.object({
    author: z.string(),
    isBot: z.boolean(),
    body: z.string(),
    createdAt: z.string(),
    /** Its page on GitHub. GitHub's command line gives none for a review. */
    url: z.string().nullable(),
    /** What a review concluded. Null for a plain comment. */
    verdict: z.enum(["approved", "changesRequested", "commented", "dismissed"]).nullable(),
})
export type ConversationEntry = z.infer<typeof conversationEntrySchema>

/** A label on the pull request. Its color is six hex digits, without the `#`. */
const pullRequestLabelSchema = z.object({ name: z.string(), color: z.string(), description: z.string() })

/** A pull request as GitHub has it right now: what the overview shows beside the commits git already gives. */
export const pullRequestOverviewSchema = z.object({
    number: z.number(),
    title: z.string(),
    url: z.string(),
    /** `owner/name`. */
    repository: z.string(),
    /**
     * The pull request's review page in Linear, when Linear follows the repository. Linear's bot leaves the
     * address in a comment on the pull request, which is the only place it can be read from.
     */
    linearReviewUrl: z.string().nullable(),
    body: z.string(),
    author: z.string(),
    /** Whether the signed-in GitHub user wrote it. GitHub won't let them approve it, so a bot does on request. */
    isOwn: z.boolean(),
    /**
     * Whether the signed-in user's approval is on it: their own approving review or, on a pull request of their
     * own, anyone's, since there the approval they asked for is submitted by a bot.
     */
    isApprovedByViewer: z.boolean(),
    /**
     * Whether GitHub takes an approval from the signed-in user: they can read the repository, it isn't archived,
     * and the conversation isn't locked to them. On a pull request of their own, whether they can post the
     * `/approve` comment, which the same rules allow.
     */
    canApprove: z.boolean(),
    state: z.enum(["open", "merged", "closed"]),
    isDraft: z.boolean(),
    baseBranch: z.string(),
    headBranch: z.string(),
    /** True when the base branch has commits the pull request doesn't. */
    isBehindBase: z.boolean(),
    hasConflicts: z.boolean(),
    /** GitHub's verdict over all reviews, or null when the repository asks for none. */
    reviewDecision: z.enum(["approved", "changesRequested", "reviewRequired"]).nullable(),
    /** Each reviewer's latest review. */
    reviews: z.array(pullRequestReviewSchema),
    requestedReviewers: z.array(z.string()),
    checks: z.array(pullRequestCheckSchema),
    /**
     * The conversation under the pull request, oldest first: its comments, and the reviews that approve, ask for
     * changes or say something. Comments on lines of the diff are not part of it.
     */
    conversation: z.array(conversationEntrySchema),
    labels: z.array(pullRequestLabelSchema),
})
export type PullRequestOverview = z.infer<typeof pullRequestOverviewSchema>
