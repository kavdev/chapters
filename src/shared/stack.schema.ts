/**
 * The schemas of GitHub stacks, and the types inferred from them. The page takes the types from `./stack` and never
 * imports this file, which keeps zod out of what it loads.
 */
import { z } from "zod"

import { chapterReviewSchema } from "./project.schema"
import { checkStateSchema } from "./pullRequest.schema"

/** One pull request of a GitHub stack, with what decides whether it can land. */
const stackPullRequestSchema = z.object({
    number: z.number(),
    title: z.string(),
    url: z.string(),
    headBranch: z.string(),
    state: z.enum(["open", "draft", "merged", "closed"]),
    isApproved: z.boolean(),
    hasChangesRequested: z.boolean(),
    hasConflicts: z.boolean(),
    /** What its checks say taken together, or null when it has none. */
    checks: checkStateSchema.nullable(),
    /** How far the reader's review of it in Chapters is, when it has one. */
    review: chapterReviewSchema.nullable(),
})
export type StackPullRequest = z.infer<typeof stackPullRequestSchema>

/** A GitHub stack: pull requests that each build on the one below, to land one after the other. */
const pullRequestStackSchema = z.object({
    /** The stack's number on GitHub. */
    number: z.number(),
    /** The branch the bottom pull request lands on. */
    baseBranch: z.string(),
    /** The stack's pull requests from the bottom up: the one that lands first is at the front. */
    pullRequests: z.array(stackPullRequestSchema),
})
export type PullRequestStack = z.infer<typeof pullRequestStackSchema>

/**
 * A pull request another one waits on, as read from two places that have nothing to do with a GitHub stack: it
 * is the one whose branch the other is based on (`isBase`), or the other's description names it in a "Depends on
 * #12" line (`isNamed`). One pull request can be both.
 */
const dependencySchema = z.object({
    pullRequest: stackPullRequestSchema,
    isBase: z.boolean(),
    isNamed: z.boolean(),
})
export type Dependency = z.infer<typeof dependencySchema>
