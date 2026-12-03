import { useEffect, useState } from "react"

/** Minutes and seconds, as the time something has been going on is shown: "4:07". */
export function formatElapsed(milliseconds: number): string {
    const totalSeconds = Math.max(0, Math.round(milliseconds / 1000))
    const minutes = Math.floor(totalSeconds / 60)
    const seconds = String(totalSeconds % 60).padStart(2, "0")

    return `${minutes}:${seconds}`
}

/** The time since something started, counted up once a second while it is shown. */
export function useElapsed(startedAt: number): string {
    const [now, setNow] = useState(() => Date.now())
    useEffect(() => {
        const timer = window.setInterval(() => setNow(Date.now()), 1000)

        return () => window.clearInterval(timer)
    }, [])

    return formatElapsed(now - startedAt)
}
