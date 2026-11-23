import type { FileDiffContentsLoader } from "@pierre/diffs"
import type { FileDiffOptions } from "@pierre/diffs/react"
import { useMemo } from "react"

import type { ChangeSelection } from "../../shared/review"
import { queryClient, trpc } from "../api"
import { DIFF_STYLES, DIFF_THEMES } from "../diffTheme"

type DiffDisplay = {
    diffStyle: "split" | "unified"
    wrapLines: boolean
    /** Show the whole file with the changes marked in it, instead of only the changed parts. */
    showWholeFile?: boolean
}

/**
 * The options every diff of one change is drawn with: the layout, the VS Code Light+ and Dark+ colors, and the
 * loader the diff library calls when the reader expands a gap. A patch holds only the changed lines and a little
 * context, so expanding needs both whole files, which are fetched from the server once and kept.
 */
export function useDiffOptions(
    reviewId: string,
    selection: ChangeSelection,
    display: DiffDisplay,
): FileDiffOptions<undefined, undefined> {
    const { diffStyle, wrapLines, showWholeFile = false } = display

    return useMemo(() => {
        const loadDiffFiles: FileDiffContentsLoader = async (fileDiff) => {
            const contents = await queryClient.fetchQuery(
                trpc.reviews.fileContents.queryOptions(
                    { reviewId, selection, path: fileDiff.name, previousPath: fileDiff.prevName ?? null },
                    { staleTime: Infinity },
                ),
            )

            return {
                oldFile: { name: fileDiff.prevName ?? fileDiff.name, contents: contents.before ?? "" },
                newFile: { name: fileDiff.name, contents: contents.after ?? "" },
            }
        }

        return {
            theme: DIFF_THEMES,
            themeType: "system",
            diffStyle,
            overflow: wrapLines ? "wrap" : "scroll",
            diffIndicators: "bars",
            hunkSeparators: "line-info",
            unsafeCSS: DIFF_STYLES,
            lineDiffType: "word-alt",
            disableFileHeader: true,
            expandUnchanged: showWholeFile,
            loadDiffFiles,
        }
    }, [reviewId, selection, diffStyle, wrapLines, showWholeFile])
}
