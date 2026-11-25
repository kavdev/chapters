/**
 * The schemas of GitHub's review threads, and the types inferred from them. The page takes the types from
 * `./reviewThread` and never imports this file, which keeps zod out of what it loads.
 */
import { z } from "zod"

import { lineSideSchema } from "./note.schema"

/** One comment of a review thread on GitHub. */
const threadCommentSchema = z.object({
    id: z.string(),
    author: z.string(),
    body: z.string(),
    createdAt: z.string(),
    url: z.string(),
    /** True for a comment of a review the reader has started on GitHub and not submitted. Only they see it. */
    isPending: z.boolean(),
})

/**
 * Where a thread is drawn in the review: in a chapter, under lines of a file's diff there, or above the file's
 * diff when its lines are in no chapter any more.
 */
const threadPlaceSchema = z.object({
    /** The chapter, by what its commit changes. */
    changeKey: z.string(),
    /** The lines in that chapter's diff, or null for a thread drawn above the file's diff. */
    lines: z.object({ side: lineSideSchema, start: z.number(), end: z.number() }).nullable(),
})
export type ThreadPlace = z.infer<typeof threadPlaceSchema>

/** A review thread of a pull request on GitHub: comments on lines of its diff, which can be resolved. */
const reviewThreadSchema = z.object({
    id: z.string(),
    path: z.string(),
    side: lineSideSchema,
    isResolved: z.boolean(),
    resolvedBy: z.string().nullable(),
    /** True when GitHub no longer finds the thread's lines in the pull request's diff. */
    isOutdated: z.boolean(),
    /** The code the thread was written on, a line to a row, as it was then. Empty for a thread on a whole file. */
    code: z.string(),
    canReply: z.boolean(),
    canResolve: z.boolean(),
    canReopen: z.boolean(),
    /** The thread's page on GitHub. */
    url: z.string(),
    comments: z.array(threadCommentSchema),
    /** Null when no chapter of the review has the thread's file. It is then only listed on the overview. */
    place: threadPlaceSchema.nullable(),
})
export type ReviewThread = z.infer<typeof reviewThreadSchema>

/** Someone, or a team, that can be mentioned in a comment on GitHub. */
const mentionableSchema = z.object({
    /** What follows the @: a login, or `organization/team`. */
    handle: z.string(),
    /** Their name, when it says more than the handle. */
    name: z.string().nullable(),
    /** Their picture on GitHub. */
    avatarUrl: z.string().nullable(),
    isTeam: z.boolean(),
})
export type Mentionable = z.infer<typeof mentionableSchema>
