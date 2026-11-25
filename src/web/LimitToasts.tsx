import { useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import type { LimitedService } from "../shared/limits.schema"

import { trpc } from "./api"
import { CloseIcon } from "./icons"
import styles from "./LimitToasts.module.css"

const WORDS: Record<LimitedService, { name: string; kept: string }> = {
    linear: { name: "Linear", kept: "Tickets stay" },
    github: { name: "GitHub", kept: "Pull requests stay" },
}

/** How long a notice that was closed stays away while its service keeps refusing. */
const STAY_CLOSED_FOR_MILLISECONDS = 15 * 60_000

function timeOf(milliseconds: number): string {
    return new Date(milliseconds).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
}

/**
 * Says so, in a corner of the page, when Linear or GitHub has refused a request because the account's limit of
 * requests is reached. The server leaves the service alone until the time named, and what was read last stays
 * on screen. A notice goes away by itself once the service is asked again.
 */
export function LimitToasts() {
    const limits = useQuery(trpc.limits.read.queryOptions()).data
    const [closedUntil, setClosedUntil] = useState<Partial<Record<LimitedService, number>>>({})
    const [now, setNow] = useState(() => Date.now())

    const current = (limits ?? []).filter((limit) => Date.parse(limit.retriesAt) > now)
    const nextEnd = current.length > 0 ? Math.min(...current.map((limit) => Date.parse(limit.retriesAt))) : null

    // Drawn again when the first limit ends, so its notice goes without waiting for anything else to change.
    useEffect(() => {
        if (nextEnd === null) {
            return
        }

        const timer = window.setTimeout(() => setNow(Date.now()), Math.max(0, nextEnd - Date.now()) + 250)

        return () => window.clearTimeout(timer)
    }, [nextEnd])

    const shown = current.filter((limit) => (closedUntil[limit.service] ?? 0) <= now)
    if (shown.length === 0) {
        return null
    }

    return (
        <div className={styles.toasts}>
            {shown.map((limit) => {
                const words = WORDS[limit.service]

                return (
                    <div key={limit.service} className={styles.toast} role="status" data-appears="above">
                        <p>
                            <strong>{words.name}'s request limit is reached.</strong> {words.kept} as they were last
                            read. Chapters asks again at {timeOf(Date.parse(limit.retriesAt))}.
                        </p>
                        <button
                            type="button"
                            className={styles.close}
                            aria-label="Close this notice"
                            title="Close"
                            onClick={() =>
                                setClosedUntil((known) => ({
                                    ...known,
                                    [limit.service]: Date.now() + STAY_CLOSED_FOR_MILLISECONDS,
                                }))
                            }
                        >
                            <CloseIcon />
                        </button>
                    </div>
                )
            })}
        </div>
    )
}
