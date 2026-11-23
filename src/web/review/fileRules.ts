import type { FileChange } from "../../shared/review"

const TEST_PATTERNS = [
    /(^|\/)tests?\//,
    /(^|\/)__tests__\//,
    /(^|\/)test_[^/]+\.py$/,
    /_test\.(py|go|rb)$/,
    /\.(test|spec)\.[cm]?[jt]sx?$/,
]

const STORY_PATTERN = /\.stories\.([cm]?[jt]sx?|mdx)$/

const GENERATED_PATTERNS = [
    /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|poetry\.lock|uv\.lock|Cargo\.lock|Gemfile\.lock)$/,
    /(^|\/)migrations\/\d+_[^/]+\.py$/,
    /\.min\.(js|css)$/,
    /\.snap$/,
    /(^|\/)(dist|build|generated|__generated__)\//,
]

/** Past this many changed lines a diff starts folded, so one huge file doesn't bury the rest. */
const LARGE_DIFF_LINES = 1500

export function isTestFile(path: string): boolean {
    return TEST_PATTERNS.some((pattern) => pattern.test(path))
}

export function isStoryFile(path: string): boolean {
    return STORY_PATTERN.test(path)
}

export function isGeneratedFile(path: string): boolean {
    return GENERATED_PATTERNS.some((pattern) => pattern.test(path))
}

export function isLargeDiff(file: FileChange): boolean {
    return file.additions + file.deletions > LARGE_DIFF_LINES
}

/** A path as the part to dim and the part to read: `src/web/` and `App.tsx`. */
export function splitPath(path: string): { directory: string; name: string } {
    const lastSlash = path.lastIndexOf("/")

    return { directory: path.slice(0, lastSlash + 1), name: path.slice(lastSlash + 1) }
}
