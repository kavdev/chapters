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

/**
 * Where GitHub takes a comment in one file of a chapter. GitHub only has a place for a comment on a line the
 * pull request changes, or within a few lines of one.
 */
const commentableLinesSchema = z.object({
    /** The lines of the new side that take a comment, as ranges of line numbers, both ends included. */
    additions: z.array(z.tuple([z.number(), z.number()])),
    /**
     * The lines the chapter removes that take a comment, by their number in the chapter's diff. GitHub numbers
     * a removed line as it was before the pull request, which is the number given here for each.
     */
    deletions: z.record(z.string(), z.number()),
})
export type CommentableLines = z.infer<typeof commentableLinesSchema>

/** A new comment on GitHub from a chapter: on lines of a file's diff, or on the whole file (`lines` null). */
export const newCommentSchema = z.object({
    /** The chapter's commit. */
    sha: z.string().regex(/^[0-9a-f]{7,64}$/),
    path: z.string(),
    lines: z
        .object({ side: lineSideSchema, start: z.number().int().positive(), end: z.number().int().positive() })
        .nullable(),
    body: z.string().trim().min(1).max(60_000),
})
export type NewComment = z.infer<typeof newCommentSchema>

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
