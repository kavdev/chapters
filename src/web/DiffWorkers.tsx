import { WorkerPoolContext } from "@pierre/diffs/react"
import { getOrCreateWorkerPoolSingleton, type WorkerPoolManager } from "@pierre/diffs/worker"
import workerScriptUrl from "@pierre/diffs/worker/worker-portable.js?url"
import { useEffect, useState, type ReactNode } from "react"

import { DIFF_THEMES } from "./diffTheme"

/** Enough to color several files at once without starting a highlighter per processor core. */
const WORKER_COUNT = 4

/**
 * Moves syntax highlighting off the page's main thread, so a commit with many files stays responsive to
 * scrolling and keys while its colors are worked out. Every diff and file viewer under this component uses the
 * pool once it is ready, and highlights on the main thread until then or if the workers fail to start.
 *
 * The worker's script is fetched and started from a blob, which a page may start whatever origin it has.
 */
export function DiffWorkers(props: { children: ReactNode }) {
    const [pool, setPool] = useState<WorkerPoolManager>()

    useEffect(() => {
        let isCancelled = false

        void fetch(workerScriptUrl)
            .then((response) => response.text())
            .then((source) => {
                if (isCancelled) {
                    return
                }

                const scriptUrl = URL.createObjectURL(new Blob([source], { type: "text/javascript" }))
                setPool(
                    getOrCreateWorkerPoolSingleton({
                        poolOptions: {
                            workerFactory: () => new Worker(scriptUrl),
                            poolSize: WORKER_COUNT,
                            onWorkerError: (event) => {
                                console.warn(
                                    "A highlighting worker failed; highlighting falls back to the page.",
                                    event,
                                )
                            },
                        },
                        highlighterOptions: { theme: DIFF_THEMES, lineDiffType: "word-alt" },
                    }),
                )
            })
            .catch((error: unknown) => {
                console.warn("The highlighting workers could not be loaded; highlighting stays on the page.", error)
            })

        return () => {
            isCancelled = true
        }
    }, [])

    return <WorkerPoolContext.Provider value={pool}>{props.children}</WorkerPoolContext.Provider>
}
