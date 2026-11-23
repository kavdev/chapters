import type { ReviewSnapshot, Settings } from "./review.schema"

// The types inferred from the schemas, handed on so that code which validates nothing never imports zod.
export type {
    ChangeSelection,
    CommitSummary,
    FileChange,
    FileMark,
    FileStatus,
    ReviewInfo,
    ReviewSnapshot,
    Settings,
    SettingsPatch,
    ViewState,
} from "./review.schema"

/**
 * The base of a review that starts at the repository's first commit, such as a review of the default branch
 * itself. There is no commit before the first one to name, so the review compares with the empty tree.
 */
export const ROOT_BASE = "(root)"

export type ReadyReviewSnapshot = Extract<ReviewSnapshot, { status: "ready" }>

/** The narrowest and the widest the rail can be dragged, in pixels. */
export const MIN_RAIL_WIDTH = 220
export const MAX_RAIL_WIDTH = 900

export const DEFAULT_SETTINGS: Settings = {
    diffStyle: "split",
    wrapLines: true,
    hideReviewed: false,
    foldTests: false,
    foldStories: false,
    foldGenerated: true,
    showRail: true,
    railWidth: null,
}
