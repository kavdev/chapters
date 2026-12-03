import { shownGuideOf, type Attention, type FileChange, type GuideState } from "../../../shared/review"

/** A run of files shown together. Without a guide there is one group with no title. */
export type FileGroup = {
    title: string | null
    description: string | null
    /** How closely the guide says to read the group. "read" when there is no guide. */
    attention: Attention
    files: FileChange[]
}

/**
 * Arranges a change's files for display: in the guide's groups and order when there is a guide and grouping is
 * on, otherwise as one untitled group in git's order. A file the guide doesn't mention is never dropped; it goes
 * into a last group, which covers a commit that changed after its guide was written.
 */
export function groupFiles(
    files: FileChange[],
    guideState: GuideState | undefined,
    groupByGuide: boolean,
): FileGroup[] {
    const shown = shownGuideOf(guideState)
    if (!groupByGuide || shown === null) {
        return [{ title: null, description: null, attention: "read", files }]
    }

    const filesByPath = new Map(files.map((file) => [file.path, file]))
    const groups: FileGroup[] = []

    for (const group of shown.guide.groups) {
        const groupFiles = group.files.flatMap((path) => {
            const file = filesByPath.get(path)
            filesByPath.delete(path)

            return file ? [file] : []
        })
        if (groupFiles.length > 0) {
            groups.push({
                title: group.title,
                description: group.description,
                attention: group.attention,
                files: groupFiles,
            })
        }
    }

    if (filesByPath.size > 0) {
        groups.push({ title: "Other files", description: null, attention: "read", files: [...filesByPath.values()] })
    }

    return groups
}
