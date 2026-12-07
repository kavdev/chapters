/**
 * The schemas of the changes Claude makes for a review's notes, and the types inferred from them. The page takes
 * the types from `./change` and never imports this file, which keeps zod out of what it loads.
 */
import { z } from "zod"

/**
 * How a fix lands in the branch.
 * - `commits`: each fix is a new commit on top of the branch. Nothing that is there is rewritten.
 * - `fold`: each fix goes into the chapter its note is on, so the branch keeps its commits and they change.
 */
export const changeModeSchema = z.enum(["commits", "fold"])
export type ChangeMode = z.infer<typeof changeModeSchema>

/**
 * How the changes stand.
 * - `running`: Claude is making them.
 * - `ready`: the last run finished. With a result, it waits to be pushed or discarded.
 * - `failed`: the last run did not finish. A result made by a run before it is still there.
 * - `pushed`: the result was pushed, and the review waits for the branch to show it.
 */
const changeStatusSchema = z.enum(["running", "ready", "failed", "pushed"])
export type ChangeStatus = z.infer<typeof changeStatusSchema>

/** The changes Claude made for a review's notes, or is making, until they are pushed or discarded. */
export const changeStateSchema = z.object({
    /** Names this set of changes. A reply Claude wrote under a note for it carries the same id. */
    id: z.string(),
    status: changeStatusSchema,
    mode: changeModeSchema,
    /** Who makes the changes, as shown to the reader: "Opus 5.5 · High". */
    writtenBy: z.string(),
    /** What Claude is doing right now, while it runs: "Changing jobs/serializers.py". */
    activity: z.string().nullable(),
    /** When the last run started. */
    startedAt: z.string(),
    /** What the last run took, once it has ended. */
    durationMs: z.number().nullable(),
    /** What the last run would have cost at API prices, as Claude Code reports it. */
    costUsd: z.number().nullable(),
    /** Why the last run did not finish. */
    error: z.string().nullable(),
    /** What Claude says it did in the last run that finished, in Markdown. */
    summary: z.string().nullable(),
    /** How many notes the last run was given. */
    noteCount: z.number(),
    /** The branch's own head when the changes were started: what a push replaces. */
    startSha: z.string(),
    /** The head Claude's changes are at, which the review shows. Null while no run has made any. */
    resultSha: z.string().nullable(),
})
export type ChangeState = z.infer<typeof changeStateSchema>

/** One commit a push would send. */
const pushedCommitSchema = z.object({ sha: z.string(), subject: z.string() })
export type PushedCommit = z.infer<typeof pushedCommitSchema>

/**
 * Where Claude's changes go from here.
 * - `pullRequest`: the review is of an open pull request whose branch is in the repository. Chapters pushes.
 * - `branch`: the review is of a local branch. The reader moves it with `command`.
 * - `none`: there is nowhere to put them, and `reason` says why: a fork's branch, a pull request that is closed, or
 *   a review of plain commits.
 */
const pushTargetSchema = z.discriminatedUnion("kind", [
    z.object({
        kind: z.literal("pullRequest"),
        /** The repository on GitHub, as `owner/name`. */
        repository: z.string(),
        branch: z.string(),
    }),
    z.object({ kind: z.literal("branch"), branch: z.string(), command: z.string() }),
    z.object({ kind: z.literal("none"), reason: z.string() }),
])
export type PushTarget = z.infer<typeof pushTargetSchema>

/** What a push of Claude's changes would do, read afresh when the reader asks to push. */
export const pushPlanSchema = z.object({
    /** The head that would be pushed. The push names it, so nothing else is pushed in its place. */
    headSha: z.string(),
    target: pushTargetSchema,
    /** The commits the branch gets, oldest first: every commit of the result that the branch does not have. */
    commits: z.array(pushedCommitSchema),
    /** The commits the branch loses, oldest first. Empty unless chapters were rewritten. */
    replaced: z.array(pushedCommitSchema),
    /** True when the branch has moved since the changes were started. They no longer sit on it, and are not pushed. */
    hasBranchMoved: z.boolean(),
    /** Files Claude left changed and not committed. They are not part of what is pushed. */
    uncommittedPaths: z.array(z.string()),
})
export type PushPlan = z.infer<typeof pushPlanSchema>

/** What the reader asks for when the changes are started. */
export const changeRequestSchema = z.object({
    /** The notes to act on, by id. */
    noteIds: z.array(z.string()).min(1),
    mode: changeModeSchema,
})
export type ChangeRequest = z.infer<typeof changeRequestSchema>
