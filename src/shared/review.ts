import type { GuideState, ReviewSnapshot, Settings, WrittenGuide } from "./review.schema"

// The types inferred from the schemas, handed on so that code which validates nothing never imports zod.
export type {
    Attention,
    Callout,
    CalloutLevel,
    ChangeSelection,
    CommitGuide,
    CommitSummary,
    FileChange,
    FileMark,
    FileStatus,
    GuideEffort,
    GuideModel,
    GuideState,
    ReviewInfo,
    ReviewSnapshot,
    Settings,
    SettingsPatch,
    UnpushedChapter,
    ViewState,
    WrittenGuide,
} from "./review.schema"

/**
 * The base of a review that starts at the repository's first commit, such as a review of the default branch
 * itself. There is no commit before the first one to name, so the review compares with the empty tree.
 */
export const ROOT_BASE = "(root)"

export type ReadyReviewSnapshot = Extract<ReviewSnapshot, { status: "ready" }>

/**
 * The guide a chapter shows: its own once written, or the one written before while a new one is being written
 * and after one failed. Null when there is none.
 */
export function shownGuideOf(state: GuideState | undefined): WrittenGuide | null {
    if (state === undefined) {
        return null
    }

    return state.status === "ready" ? state : state.earlier
}

/** The models that can write guides, by the name the settings store. Scouts under them run on Sonnet. */
export const GUIDE_MODELS = {
    "opus-5.5": { label: "Opus 5.5", id: "claude-opus-5-5" },
    "fable-5.2": { label: "Fable 5.2", id: "claude-fable-5-2" },
} as const

/** The names of the models, in the order they are offered. */
export const GUIDE_MODEL_NAMES = Object.keys(GUIDE_MODELS) as (keyof typeof GUIDE_MODELS)[]

export const GUIDE_EFFORTS = { medium: "Medium", high: "High", xhigh: "Extra high" } as const

/** The names of the efforts, the lightest first, as they are offered. */
export const GUIDE_EFFORT_NAMES = Object.keys(GUIDE_EFFORTS) as (keyof typeof GUIDE_EFFORTS)[]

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
    groupByGuide: true,
    groupByTicket: false,
    foldReviewed: false,
    railWidth: null,
    guideModel: "opus-5.5",
    guideEffort: "high",
    askModel: "opus-5.5",
    askEffort: "high",
    // Choosing screens needs less thought than writing a guide: at medium it picked well on the runs tried.
    screensModel: "opus-5.5",
    screensEffort: "medium",
    claudeReplies: true,
    changeModel: "opus-5.5",
    changeEffort: "high",
    changeMode: "fold",
}
