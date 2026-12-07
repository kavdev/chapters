import { describe, expect, it } from "vitest"

import { stepsOf } from "./askActivity"

const directory = "/data/asks/abc-123"

function calls(...uses: { name: string; input: Record<string, unknown> }[]) {
    return { type: "assistant", message: { content: uses.map((use) => ({ type: "tool_use", ...use })) } }
}

function activityOf(name: string, input: Record<string, unknown>): string | undefined {
    return stepsOf(calls({ name, input }), directory)[0]?.activity
}

describe("stepsOf", () => {
    it("names a file as the reader knows it, and counts it as a file read", () => {
        const [step] = stepsOf(calls({ name: "Read", input: { file_path: `${directory}/core/mixins.py` } }), directory)

        expect(step).toEqual({ activity: "Reading core/mixins.py", file: "core/mixins.py", isLookup: false })
    })

    it("says what a file of the review folder is, without counting it as code", () => {
        expect(activityOf("Read", { file_path: `${directory}/.chapters/tickets/ENG-4571.md` })).toBe(
            "Reading the ticket ENG-4571",
        )
        expect(activityOf("Read", { file_path: ".chapters/chapter-02.patch" })).toBe("Reading chapter 2's diff")
        expect(activityOf("Read", { file_path: ".chapters/pull-request.md" })).toBe(
            "Reading the pull request's conversation",
        )
        expect(
            stepsOf(calls({ name: "Read", input: { file_path: ".chapters/chapter-02.patch" } }), directory)[0]?.file,
        ).toBeNull()
    })

    it("describes a search, a lookup and the web", () => {
        expect(activityOf("Grep", { pattern: "perform_create" })).toBe("Searching for perform_create")
        expect(activityOf("Bash", { command: ".chapters/lookup ticket ENG-12" })).toBe("Looking up ENG-12 in Linear")
        expect(activityOf("Bash", { command: "./.chapters/lookup pr 6851" })).toBe(
            "Looking up pull request #6851 on GitHub",
        )
        expect(activityOf("Bash", { command: ".chapters/lookup git log -3 -- core/mixins.py" })).toBe(
            "Reading the history: git log -3 -- core/mixins.py",
        )
        expect(activityOf("WebFetch", { url: "https://docs.djangoproject.com/en/5.2/ref/models/" })).toBe(
            "Reading docs.djangoproject.com",
        )
        expect(
            stepsOf(calls({ name: "Bash", input: { command: ".chapters/lookup ticket ENG-12" } }), directory)[0],
        ).toMatchObject({ isLookup: true })
    })

    it("names the file Claude changes or writes, without counting it as a file read", () => {
        expect(
            stepsOf(calls({ name: "Edit", input: { file_path: `${directory}/jobs/views.py` } }), directory),
        ).toEqual([{ activity: "Changing jobs/views.py", file: null, isLookup: false }])
        expect(activityOf("MultiEdit", { file_path: "jobs/models.py" })).toBe("Changing jobs/models.py")
        expect(activityOf("NotebookEdit", { notebook_path: `${directory}/analysis.ipynb` })).toBe(
            "Changing analysis.ipynb",
        )
        expect(activityOf("Write", { file_path: `${directory}/jobs/tests/test_views.py` })).toBe(
            "Writing jobs/tests/test_views.py",
        )
    })

    it("says the reply is being written when Claude hands in an answer in a given shape", () => {
        const [step] = stepsOf(calls({ name: "StructuredOutput", input: { reply: "Yes.", options: [] } }), directory)

        expect(step).toEqual({ activity: "Writing the reply", file: null, isLookup: false })
    })

    it("gives one step for each call of a message, and says when the answer is being written", () => {
        const both = calls(
            { name: "Grep", input: { pattern: "index" } },
            { name: "Glob", input: { pattern: "**/*.py" } },
        )
        const words = { type: "assistant", message: { content: [{ type: "text", text: "No." }] } }

        expect(stepsOf(both, directory).map((step) => step.activity)).toEqual([
            "Searching for index",
            "Looking for files like **/*.py",
        ])
        expect(stepsOf(words, directory).map((step) => step.activity)).toEqual(["Writing the answer"])
        expect(stepsOf({ type: "user", message: { content: [{ type: "tool_result" }] } }, directory)).toEqual([])
    })
})
