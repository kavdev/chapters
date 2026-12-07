/**
 * The schemas of a review, its guides and its settings, and the types inferred from them. The page takes the types
 * from `./review` and never imports this file, which keeps zod out of what it loads.
 */
import { z } from "zod"

import { changeModeSchema } from "./change.schema"
import { GUIDE_EFFORT_NAMES, GUIDE_MODEL_NAMES, MAX_RAIL_WIDTH, MIN_RAIL_WIDTH } from "./review"

/** How a file changed between two trees, as git reports it. */
const fileStatusSchema = z.enum(["added", "modified", "deleted", "renamed", "copied", "typeChanged"])
export type FileStatus = z.infer<typeof fileStatusSchema>

/** One file's change inside one commit, or inside the whole range. */
const fileChangeSchema = z.object({
    path: z.string(),
    /** The path before a rename or copy, otherwise null. */
    previousPath: z.string().nullable(),
    status: fileStatusSchema,
    additions: z.number(),
    deletions: z.number(),
    isBinary: z.boolean(),
    /**
     * Identifies the content of this file's diff. Two diffs that add and remove the same lines share a key, even
     * when their commits have different SHAs. Reviewed marks are stored against it.
     */
    diffKey: z.string(),
})
export type FileChange = z.infer<typeof fileChangeSchema>

const commitSummarySchema = z.object({
    sha: z.string(),
    /** The revision this commit is compared with: its first parent, or the empty tree for a root commit. */
    parentRevision: z.string(),
    subject: z.string(),
    body: z.string(),
    authorName: z.string(),
    authoredAt: z.string(),
    isMerge: z.boolean(),
    files: z.array(fileChangeSchema),
    /**
     * Identifies what this commit changes: a hash of its files' paths and diff keys. Like a diff key it survives a
     * rebase, so a guide written for the commit is found again under its new SHA.
     */
    changeKey: z.string(),
})
export type CommitSummary = z.infer<typeof commitSummarySchema>

const reviewInfoSchema = z.object({
    id: z.string(),
    title: z.string(),
    kind: z.enum(["range", "pullRequest"]),
    repositoryPath: z.string(),
    baseRef: z.string(),
    headRef: z.string(),
    pullRequestNumber: z.number().nullable(),
    pullRequestUrl: z.string().nullable(),
    openedAt: z.string(),
})
export type ReviewInfo = z.infer<typeof reviewInfoSchema>

/**
 * A chapter that Claude's changes added (`added`) or changed (`rewritten`), with the files of it that are not as
 * the branch has them.
 */
const unpushedChapterSchema = z.object({
    kind: z.enum(["added", "rewritten"]),
    paths: z.array(z.string()),
    /** The commit the branch has in a rewritten chapter's place, to compare a file with. Null for an added one. */
    earlierSha: z.string().nullable(),
})
export type UnpushedChapter = z.infer<typeof unpushedChapterSchema>

/** Everything the page needs to draw a review, read from git at one moment. */
const reviewSnapshotSchema = z.discriminatedUnion("status", [
    z.object({
        status: z.literal("ready"),
        review: reviewInfoSchema,
        baseSha: z.string(),
        /** The head the commits end at: the branch's own, or Claude's changes while they are not pushed. */
        headSha: z.string(),
        mergeBaseSha: z.string(),
        /** Oldest first, along the head's first parents. */
        commits: z.array(commitSummarySchema),
        /** Changes whenever the commits do. The page compares it to know its copy is out of date. */
        fingerprint: z.string(),
        /**
         * Set while the commits are Claude's changes and not the branch as it is: the branch's own head, and the
         * chapters that differ from it, by change key. Null when the review shows the branch itself.
         */
        unpushed: z
            .object({ ownHeadSha: z.string(), chapters: z.record(z.string(), unpushedChapterSchema) })
            .nullable()
            .default(null),
    }),
    z.object({
        status: z.literal("unavailable"),
        review: reviewInfoSchema,
        /** Why git could not produce the range, in words a person can act on. */
        reason: z.string(),
    }),
])
export type ReviewSnapshot = z.infer<typeof reviewSnapshotSchema>

/** A commit named by its SHA. Nothing else is accepted, so a caller can't pass git an option in its place. */
export const shaSchema = z.string().regex(/^[0-9a-f]{7,64}$/)

/**
 * A diff the page can ask for: what one commit changes, or everything between two revisions. A file's story uses
 * the second to show the file as a commit left it, compared with the review's base.
 */
export const changeSelectionSchema = z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("commit"), sha: shaSchema }),
    z.object({ kind: z.literal("range"), fromSha: shaSchema, toSha: shaSchema }),
])
export type ChangeSelection = z.infer<typeof changeSelectionSchema>

/** How serious a callout is. See `calloutSchema`. */
const calloutLevelSchema = z.enum(["info", "warning", "danger"])
export type CalloutLevel = z.infer<typeof calloutLevelSchema>

/**
 * Something in a commit the reviewer should know before reading on.
 * - `danger`: could lose or corrupt data, money or access, cannot be undone, or breaks code that depends on it.
 * - `warning`: changes behaviour beyond what the commit says, or changes something much other code depends on.
 * - `info`: context that saves reading time.
 */
const calloutSchema = z.object({
    level: calloutLevelSchema,
    title: z.string(),
    /** The evidence: what was found and where. */
    body: z.string(),
    /** The file the callout is about, or null when it is about the commit as a whole. */
    path: z.string().nullable().default(null),
})
export type Callout = z.infer<typeof calloutSchema>

/** How much of the reviewer's attention a group of files needs. */
const attentionSchema = z.enum(["skim", "read", "close"])
export type Attention = z.infer<typeof attentionSchema>

/** A reading guide for one commit: its files arranged into groups that are read together. */
export const commitGuideSchema = z.object({
    /** What the commit does and the order to read it in. */
    summary: z.string(),
    /** Few or none. A guide written before callouts existed has none. */
    callouts: z.array(calloutSchema).default([]),
    /** In reading order. Every file of the commit is in exactly one group. */
    groups: z.array(
        z.object({
            title: z.string(),
            /** What changes in these files and what to check while reading them. */
            description: z.string(),
            attention: attentionSchema.default("read"),
            files: z.array(z.string()),
        }),
    ),
})
export type CommitGuide = z.infer<typeof commitGuideSchema>

export const guideModelSchema = z.enum(GUIDE_MODEL_NAMES)
export type GuideModel = z.infer<typeof guideModelSchema>

export const guideEffortSchema = z.enum(GUIDE_EFFORT_NAMES)
export type GuideEffort = z.infer<typeof guideEffortSchema>

/** A guide as it was written, and who wrote it at what cost. */
const writtenGuideSchema = z.object({
    guide: commitGuideSchema,
    /** Who wrote it, as shown to the reader: "Opus 5.5 · High". */
    writtenBy: z.string(),
    durationMilliseconds: z.number().nullable(),
    /** What the run would have cost at API prices, as Claude Code reports it. A measure of usage. */
    costUsd: z.number().nullable(),
})
export type WrittenGuide = z.infer<typeof writtenGuideSchema>

const guideStateSchema = z.discriminatedUnion("status", [
    z.object({
        status: z.literal("running"),
        /** When the guide was asked for, in milliseconds since the epoch, so the page can show how long it takes. */
        startedAt: z.number(),
        /** The guide written before, which stays until the new one is ready. */
        earlier: writtenGuideSchema.nullable(),
    }),
    writtenGuideSchema.extend({ status: z.literal("ready") }),
    z.object({
        status: z.literal("failed"),
        error: z.string(),
        /** The guide written before the run that failed. */
        earlier: writtenGuideSchema.nullable(),
    }),
])
export type GuideState = z.infer<typeof guideStateSchema>

export const fileMarkSchema = z.object({
    path: z.string(),
    diffKey: z.string(),
    /** Null only on marks kept from an earlier version, which had a view of all changes at once. */
    commitSubject: z.string().nullable(),
    commitSha: shaSchema.nullable(),
})
export type FileMark = z.infer<typeof fileMarkSchema>

/**
 * What the page remembers about a review between visits. It lives on the server, so a reload, another tab or
 * another browser comes back to the same place.
 */
export const viewStateSchema = z.object({
    /**
     * The commit last on screen. The subject finds it again after a rebase changes its SHA. A stored value in a
     * shape this version doesn't know is read as no selection.
     */
    selection: z.object({ sha: z.string(), subject: z.string() }).nullable().default(null).catch(null),
    /** Files folded (true) or unfolded (false) by hand, keyed by `foldKey`. Other files follow the defaults. */
    foldOverrides: z.record(z.string(), z.boolean()).default({}),
    /**
     * Rail rows whose file list was opened (true) or closed (false) by hand, by the commit's change key. A row
     * not listed shows its files while it is the open one.
     */
    railExpansion: z.record(z.string(), z.boolean()).default({}),
    /** The path of the file the reader was on in the open commit, which a reload returns to. */
    currentPath: z.string().nullable().default(null),
    /** Whether the pull request overview was on screen in place of a commit, which a reload returns to as well. */
    isOverviewOpen: z.boolean().default(false),
})
export type ViewState = z.infer<typeof viewStateSchema>

const settingsFields = {
    diffStyle: z.enum(["split", "unified"]),
    wrapLines: z.boolean(),
    hideReviewed: z.boolean(),
    /** Whether test files start folded. */
    foldTests: z.boolean(),
    /** Whether Storybook stories start folded. */
    foldStories: z.boolean(),
    /** Whether lock files, migrations and other generated files start folded. */
    foldGenerated: z.boolean(),
    showRail: z.boolean(),
    /** Whether a commit's files are shown in its guide's groups, when it has a guide. */
    groupByGuide: z.boolean(),
    /** Whether the rail puts neighbouring chapters that name the same Linear ticket under one heading. */
    groupByTicket: z.boolean(),
    /** Whether neighbouring chapters with every file reviewed are folded into one row in the rail. */
    foldReviewed: z.boolean(),
    /** How wide the rail was dragged, in pixels. Null leaves it at its usual share of the window. */
    railWidth: z.number().int().min(MIN_RAIL_WIDTH).max(MAX_RAIL_WIDTH).nullable(),
    /** The Claude model that writes guides, and how hard it thinks. */
    guideModel: guideModelSchema,
    guideEffort: guideEffortSchema,
    /** The Claude model that answers a question asked in a note, or replies under one, and how hard it thinks. */
    askModel: guideModelSchema,
    askEffort: guideEffortSchema,
    /** The Claude model that chooses a commit's screens, and how hard it thinks. */
    screensModel: guideModelSchema,
    screensEffort: guideEffortSchema,
    /** Whether Claude replies under a note as soon as it is saved. */
    claudeReplies: z.boolean(),
    /** The Claude model that makes the changes the notes ask for, how hard it thinks, and how a fix lands. */
    changeModel: guideModelSchema,
    changeEffort: guideEffortSchema,
    changeMode: changeModeSchema,
}

const settingsSchema = z.object(settingsFields)
export type Settings = z.infer<typeof settingsSchema>

/** Any subset of the settings: what an update sends, and what an older stored copy may hold. */
export const settingsPatchSchema = z.object(settingsFields).partial()
export type SettingsPatch = z.infer<typeof settingsPatchSchema>

/**
 * The settings in a stored value, one setting at a time. A setting that is missing, renamed since, or holding a
 * value that is no longer allowed is left out, so it falls back to its default without taking the others with it.
 */
export function readStoredSettings(stored: unknown): SettingsPatch {
    if (typeof stored !== "object" || stored === null) {
        return {}
    }

    const valid: Record<string, unknown> = {}
    for (const [name, schema] of Object.entries(settingsFields)) {
        const parsed = schema.safeParse((stored as Record<string, unknown>)[name])
        if (parsed.success) {
            valid[name] = parsed.data
        }
    }

    return valid as SettingsPatch
}

export const DEFAULT_VIEW_STATE: ViewState = viewStateSchema.parse({})
