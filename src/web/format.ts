import { ROOT_BASE } from "../shared/review"

/** `refs/heads/feature/x` as `feature/x`, `refs/remotes/origin/main` as `origin/main`, a SHA as its first 7. */
export function shortRef(ref: string): string {
    if (ref === ROOT_BASE) {
        return "the first commit"
    }
    if (/^[0-9a-f]{40,64}$/.test(ref)) {
        return shortSha(ref)
    }

    return ref.replace(/^refs\/(heads|remotes)\//, "").replace(/^refs\/chapters\/pull\/(\d+)$/, "pull request #$1")
}

export function shortSha(sha: string): string {
    return sha.slice(0, 7)
}

/** An amount with the word for what is counted: "1 note", "3 notes". */
export function count(amount: number, one: string, many: string): string {
    return `${amount} ${amount === 1 ? one : many}`
}

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })

const dayFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric" })
const dayWithYearFormat = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" })

/** A date as a byline says it: "Nov 18", with the year when that is not this year. */
export function formatDay(isoDate: string, now: Date = new Date()): string {
    const date = new Date(isoDate)
    if (Number.isNaN(date.getTime())) {
        return isoDate
    }

    return (date.getFullYear() === now.getFullYear() ? dayFormat : dayWithYearFormat).format(date)
}

export function formatDate(isoDate: string): string {
    const date = new Date(isoDate)

    return Number.isNaN(date.getTime()) ? isoDate : dateFormat.format(date)
}
