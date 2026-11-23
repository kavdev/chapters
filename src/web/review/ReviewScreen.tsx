import { useMutation, useQuery } from "@tanstack/react-query"
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react"

import {
    DEFAULT_SETTINGS,
    MAX_RAIL_WIDTH,
    MIN_RAIL_WIDTH,
    type CommitSummary,
    type FileChange,
    type FileMark,
    type GuideState,
    type ReadyReviewSnapshot,
    type Settings,
    type SettingsPatch,
    type ViewState,
} from "../../shared/review"
import { buildMarkIndex, commitProgress, fileReviewState } from "../../shared/reviewState"
import { queryClient, trpc } from "../api"
import { shortRef } from "../format"
import { MessagePage } from "../MessagePage"
import { LoadingArea } from "../Skeleton"

import { ChangePane } from "./ChangePane"
import { CommitRail } from "./CommitRail"
import { groupFiles } from "./guides/fileGroups"
import { GuideDialog } from "./guides/GuideDialog"
import {
    foldKey,
    initialPinnedCommit,
    isCurrent,
    pinCommit,
    successorOf,
    toRememberedSelection,
    type PinnedCommit,
} from "./pinnedCommit"
import styles from "./ReviewScreen.module.css"

/** How long the selection and folds sit unchanged before they are saved. */
const SAVE_VIEW_STATE_AFTER_MILLISECONDS = 400

/** Loads a review and shows it. Everything below this component can assume the data is there. */
export function ReviewScreen(props: { reviewId: string }) {
    const { reviewId } = props
    const snapshotQuery = useQuery(trpc.reviews.snapshot.queryOptions({ reviewId }))
    const marksQuery = useQuery(trpc.marks.list.queryOptions({ reviewId }))
    const settingsQuery = useQuery(trpc.settings.read.queryOptions())
    const guidesQuery = useQuery(trpc.guides.list.queryOptions({ reviewId }))
    // Read once: after that the page itself is the source of the selection and folds, and only writes them.
    const viewStateQuery = useQuery(trpc.reviews.viewState.queryOptions({ reviewId }, { staleTime: Infinity }))

    const failure = snapshotQuery.error ?? marksQuery.error ?? viewStateQuery.error
    if (failure) {
        return (
            <MessagePage title="This review could not be loaded">
                <p>{failure.message}</p>
            </MessagePage>
        )
    }

    const snapshot = snapshotQuery.data
    if (!snapshot || !marksQuery.data || !viewStateQuery.data) {
        return <LoadingArea>Loading the review…</LoadingArea>
    }
    if (snapshot.status === "unavailable") {
        return (
            <MessagePage title={snapshot.review.title}>
                <p>{snapshot.reason}</p>
            </MessagePage>
        )
    }

    const initialPinned = initialPinnedCommit(snapshot, viewStateQuery.data, buildMarkIndex(marksQuery.data))
    if (!initialPinned) {
        return (
            <MessagePage title={snapshot.review.title}>
                <p>There are no commits to review here: the head has nothing the base doesn't.</p>
            </MessagePage>
        )
    }

    return (
        <ReviewWorkspace
            snapshot={snapshot}
            marks={marksQuery.data}
            settings={settingsQuery.data ?? DEFAULT_SETTINGS}
            guideStates={guidesQuery.data ?? {}}
            initialPinned={initialPinned}
            initialViewState={viewStateQuery.data}
        />
    )
}

type ReviewWorkspaceProps = {
    snapshot: ReadyReviewSnapshot
    marks: FileMark[]
    settings: Settings
    /** The guide state of each commit that has one, by the commit's change key. */
    guideStates: Record<string, GuideState>
    /** The commit to open on. Read once, when the review is first shown. */
    initialPinned: PinnedCommit
    initialViewState: ViewState
}

/** The review itself: the rail, the open change, and the state that connects them. */
function ReviewWorkspace(props: ReviewWorkspaceProps) {
    const { snapshot, marks, settings, guideStates } = props
    const reviewId = snapshot.review.id
    const markIndex = useMemo(() => buildMarkIndex(marks), [marks])

    const [pinned, setPinned] = useState(props.initialPinned)
    const [foldOverrides, setFoldOverrides] = useState(props.initialViewState.foldOverrides)
    const [railExpansion, setRailExpansion] = useState(props.initialViewState.railExpansion)
    /** The file the keyboard acts on. Remembered with the review, so a reload comes back to it. */
    const [currentPath, setCurrentPath] = useState(props.initialViewState.currentPath)
    // A request to bring a file into view. It starts as the remembered file, which is how a reload returns there.
    const [shownFile, setShownFile] = useState<{ path: string; request: number } | null>(() =>
        props.initialViewState.currentPath ? { path: props.initialViewState.currentPath, request: 1 } : null,
    )
    const isPinnedCurrent = isCurrent(pinned, snapshot)

    // The tab says which review it holds, in as few letters as a tab has room for: its branch.
    const tabTitle = shortRef(snapshot.review.headRef)
    useEffect(() => {
        document.title = `${tabTitle} · Chapters`

        return () => {
            document.title = "Chapters"
        }
    }, [tabTitle])

    /**
     * Opens a commit, from the rail or a key. Its files drop down in the rail with it, and stay
     * until they are hidden by hand: a reader who opens a chapter nearly always wants to see what is in it.
     */
    function openCommit(sha: string): void {
        setPinned((current) => pinCommit(snapshot, sha) ?? current)

        const commit = snapshot.commits.find((candidate) => candidate.sha === sha)
        if (commit) {
            setRailExpanded([commit.changeKey], true)
        }
    }

    /**
     * Opens the nearest commit after or before the open one that still has a file to review. In a long review
     * most neighbors are read already, and walking through them one by one is the slow way to the next that is
     * not.
     */
    function openUnreviewedCommit(step: 1 | -1): void {
        const from = snapshot.commits.findIndex((candidate) => candidate.sha === pinned.commit.sha)
        if (from < 0) {
            return
        }

        const onward = step === 1 ? snapshot.commits.slice(from + 1) : snapshot.commits.slice(0, from).reverse()
        const unreviewed = onward.find((candidate) => {
            const progress = commitProgress(markIndex, candidate)

            return progress.reviewed < progress.total
        })
        if (unreviewed) {
            openCommit(unreviewed.sha)
        }
    }

    const { mutate: saveViewState } = useMutation(trpc.reviews.setViewState.mutationOptions())
    useEffect(() => {
        const viewState: ViewState = {
            selection: toRememberedSelection(pinned),
            foldOverrides,
            railExpansion,
            currentPath,
        }
        const timer = window.setTimeout(() => {
            saveViewState({ reviewId, viewState })
            // Keep the cached copy current too, for when this screen is shown again without a page reload.
            queryClient.setQueryData(trpc.reviews.viewState.queryKey({ reviewId }), viewState)
        }, SAVE_VIEW_STATE_AFTER_MILLISECONDS)

        return () => window.clearTimeout(timer)
    }, [pinned, foldOverrides, railExpansion, currentPath, reviewId, saveViewState])

    const marksKey = trpc.marks.list.queryKey({ reviewId })
    const { mutate: saveMarks } = useMutation(
        trpc.marks.set.mutationOptions({
            // Whether it worked or not, end on what the server holds.
            onSettled: () => queryClient.invalidateQueries({ queryKey: marksKey }),
        }),
    )

    /** Marks or unmarks diffs. The page shows the change at once, in the same tick as the click. */
    function setMarks(changed: FileMark[], reviewed: boolean): void {
        void queryClient.cancelQueries({ queryKey: marksKey })
        queryClient.setQueryData(marksKey, (current) => {
            const untouched = (current ?? []).filter(
                (mark) => !changed.some((change) => change.path === mark.path && change.diffKey === mark.diffKey),
            )

            return reviewed ? [...untouched, ...changed] : untouched
        })

        saveMarks({ reviewId, marks: changed, reviewed })
    }

    const { mutate: saveSettings } = useMutation(
        trpc.settings.update.mutationOptions({
            onMutate: (changes: SettingsPatch) => {
                queryClient.setQueryData(trpc.settings.read.queryKey(), (current) => ({
                    ...(current ?? DEFAULT_SETTINGS),
                    ...changes,
                }))
            },
        }),
    )

    // The rail's width: as it is being dragged right now, or as it was last left, or its usual share of the window.
    const workspace = useRef<HTMLDivElement>(null)
    const [draggedWidth, setDraggedWidth] = useState<number | null>(null)
    const railWidth = draggedWidth ?? settings.railWidth

    /** The width the rail gets when its edge is dragged to a place across the window, kept within its limits. */
    function widthAt(clientX: number): number {
        const bounds = workspace.current?.getBoundingClientRect()
        const widest = Math.min(MAX_RAIL_WIDTH, Math.round((bounds?.width ?? 1200) * 0.6))

        return Math.max(MIN_RAIL_WIDTH, Math.min(widest, Math.round(clientX - (bounds?.left ?? 0))))
    }

    const { mutate: writeGuides } = useMutation(trpc.guides.generate.mutationOptions())
    const pinnedGuide = guideStates[pinned.commit.changeKey]
    const groups = useMemo(
        () => groupFiles(pinned.commit.files, pinnedGuide, settings.groupByGuide),
        [pinned, pinnedGuide, settings.groupByGuide],
    )
    /**
     * The guide dialog, when it is open, with the chapters it opens ticked (by change key). Every "write guide"
     * button opens it, so a guide is never started without the model being shown first.
     */
    const [guideRequest, setGuideRequest] = useState<{ selection: string[] } | null>(null)

    /** Whether a chapter lists its files in the rail: as set by hand, or else only while it is the open one. */
    const isRailExpanded = (commit: CommitSummary): boolean =>
        railExpansion[commit.changeKey] ?? (isPinnedCurrent && pinned.commit.sha === commit.sha)

    const allChangeKeys = snapshot.commits.map((commit) => commit.changeKey)
    const toggleAllRailFiles = (): void => setRailExpanded(allChangeKeys, !snapshot.commits.every(isRailExpanded))
    const askForAllGuides = (): void => setGuideRequest({ selection: allChangeKeys })

    function setRailExpanded(changeKeys: string[], isExpanded: boolean): void {
        setRailExpansion((current) => ({
            ...current,
            ...Object.fromEntries(changeKeys.map((changeKey) => [changeKey, isExpanded])),
        }))
    }

    const stateOfFile = useCallback(
        (file: FileChange) => fileReviewState(markIndex, file, pinned.commit.subject),
        [markIndex, pinned],
    )

    /**
     * The commit a file was in when it was last marked as reviewed in this chapter, when its diff has changed
     * since. Null when there is no such mark, or it is of the commit on screen.
     */
    function reviewedShaOf(file: FileChange): string | null {
        const earlierMark = marks.findLast(
            (mark) =>
                mark.path === file.path &&
                mark.commitSubject === pinned.commit.subject &&
                mark.diffKey !== file.diffKey &&
                mark.commitSha !== null &&
                mark.commitSha !== pinned.commit.sha,
        )

        return earlierMark?.commitSha ?? null
    }

    function toggleReviewed(file: FileChange): void {
        const mark: FileMark = {
            path: file.path,
            diffKey: file.diffKey,
            commitSubject: pinned.commit.subject,
            commitSha: pinned.commit.sha,
        }
        setMarks([mark], stateOfFile(file) !== "reviewed")

        // Let the file follow its new state: reviewed files fold, unreviewed ones open.
        setFoldOverrides((current) => {
            const { [foldKey(file)]: _removed, ...remaining } = current

            return remaining
        })
    }

    return (
        <div
            ref={workspace}
            className={`${styles.workspace} ${settings.showRail ? "" : styles.withoutRail}`}
            style={railWidth === null ? undefined : ({ "--rail-width": `${railWidth}px` } as CSSProperties)}
        >
            {settings.showRail && (
                <CommitRail
                    snapshot={snapshot}
                    markIndex={markIndex}
                    pinned={pinned}
                    isPinnedCurrent={isPinnedCurrent}
                    guideStates={guideStates}
                    groupByGuide={settings.groupByGuide}
                    expansion={railExpansion}
                    onAskForGuides={askForAllGuides}
                    onSetExpanded={setRailExpanded}
                    onPinCommit={openCommit}
                    onShowFile={(sha, path) => {
                        // A file of another commit opens that commit first. One already open stays as it is,
                        // so its diff is not swapped for a newer version by a click in the rail.
                        if (!(isPinnedCurrent && pinned.commit.sha === sha)) {
                            setPinned((current) => pinCommit(snapshot, sha) ?? current)
                        }
                        setShownFile((current) => ({ path, request: (current?.request ?? 0) + 1 }))
                    }}
                />
            )}
            {settings.showRail && (
                <div
                    className={`${styles.resizer} ${draggedWidth === null ? "" : styles.dragging}`}
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="The width of the chapter list"
                    title="Drag to make the chapter list wider or narrower. Double-click to set it back."
                    onPointerDown={(event) => {
                        event.currentTarget.setPointerCapture(event.pointerId)
                        setDraggedWidth(widthAt(event.clientX))
                    }}
                    onPointerMove={(event) => {
                        if (draggedWidth !== null) {
                            setDraggedWidth(widthAt(event.clientX))
                        }
                    }}
                    onPointerUp={() => {
                        if (draggedWidth !== null) {
                            saveSettings({ railWidth: draggedWidth })
                            setDraggedWidth(null)
                        }
                    }}
                    onPointerCancel={() => setDraggedWidth(null)}
                    onDoubleClick={() => saveSettings({ railWidth: null })}
                />
            )}
            <ChangePane
                snapshot={snapshot}
                pinned={pinned}
                isPinnedCurrent={isPinnedCurrent}
                settings={settings}
                foldOverrides={foldOverrides}
                shownFile={shownFile}
                groups={groups}
                guideState={pinnedGuide}
                currentPath={currentPath}
                onSetCurrentPath={setCurrentPath}
                onAskForGuide={() => setGuideRequest({ selection: [pinned.commit.changeKey] })}
                onToggleRailFiles={() => setRailExpanded([pinned.commit.changeKey], !isRailExpanded(pinned.commit))}
                onToggleAllRailFiles={toggleAllRailFiles}
                stateOfFile={stateOfFile}
                reviewedShaOf={reviewedShaOf}
                onUpdate={() => setPinned((current) => successorOf(current, snapshot) ?? current)}
                onPinCommit={openCommit}
                onPinUnreviewed={openUnreviewedCommit}
                onSetFold={(file, isFolded) =>
                    setFoldOverrides((current) => ({ ...current, [foldKey(file)]: isFolded }))
                }
                onSetAllFolds={(files, isFolded) =>
                    setFoldOverrides((current) => ({
                        ...current,
                        ...Object.fromEntries(files.map((file) => [foldKey(file), isFolded])),
                    }))
                }
                onToggleReviewed={toggleReviewed}
                onChangeSettings={saveSettings}
            />

            {guideRequest && (
                <GuideDialog
                    snapshot={snapshot}
                    guideStates={guideStates}
                    initialSelection={guideRequest.selection}
                    settings={settings}
                    onWrite={(changeKeys, model, effort) => writeGuides({ reviewId, changeKeys, model, effort })}
                    onClose={() => setGuideRequest(null)}
                />
            )}
        </div>
    )
}
