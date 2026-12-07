import { count } from "../../format"

/** What Claude took to write an answer or a reply, as both keep it. */
type RunFacts = {
    writtenBy: string
    durationMs: number | null
    costUsd: number | null
    filesRead: number
    lookups: number
}

/** Who wrote it, how long it took, what it cost and what it read: "Fable 5.2 · High · 41s · $0.18 · read 6 files". */
export function describeRun(run: RunFacts): string {
    const parts = [run.writtenBy]
    if (run.durationMs !== null) {
        parts.push(`${Math.round(run.durationMs / 1000)}s`)
    }
    if (run.costUsd !== null) {
        parts.push(`$${run.costUsd.toFixed(2)}`)
    }

    const read = [
        ...(run.filesRead > 0 ? [count(run.filesRead, "file", "files")] : []),
        ...(run.lookups > 0 ? [count(run.lookups, "lookup", "lookups")] : []),
    ]
    if (read.length > 0) {
        parts.push(`read ${read.join(", ")}`)
    }

    return parts.join(" · ")
}
