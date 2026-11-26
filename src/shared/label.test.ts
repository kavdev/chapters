import { describe, expect, it } from "vitest"

import type { PullRequestCheck } from "./pullRequest"

import { arrangeLabels, checksOf, describeWorkflows, type LabelWorkflows, type RepositoryLabel } from "./label"

function label(name: string, workflows: LabelWorkflows | null = null): RepositoryLabel {
    return { name, color: "000000", description: "", workflows }
}

function workflows(changes: Partial<LabelWorkflows> = {}): LabelWorkflows {
    return { starts: "Full suite", file: "full-suite.yml", takesItselfOff: false, readBy: [], ...changes }
}

describe("arrangeLabels", () => {
    it("groups labels that share a prefix, and leaves a prefix only one label has as part of its name", () => {
        const arranged = arrangeLabels([
            label("review: safe"),
            label("dependencies"),
            label("review: not safe"),
            label("area: billing"),
        ])

        expect(arranged.groups).toEqual([
            { prefix: "review", labels: [label("review: safe"), label("review: not safe")] },
        ])
        expect(arranged.others.map((each) => each.name)).toEqual(["dependencies", "area: billing"])
    })

    it("puts the labels that start a workflow apart, and leaves out one whose workflow takes it off", () => {
        const arranged = arrangeLabels([
            label("python"),
            label("full suite", workflows()),
            label("agentic review", workflows({ starts: "Agentic review", takesItselfOff: true })),
        ])

        expect(arranged.workflows.map((each) => each.name)).toEqual(["full suite"])
        expect(arranged.others.map((each) => each.name)).toEqual(["python"])
    })
})

describe("describeWorkflows", () => {
    it("says what adding the label runs, and what else reads it while it is on", () => {
        expect(describeWorkflows(workflows())).toBe("Runs Full suite when added")
        expect(describeWorkflows(workflows({ readBy: ["Backend tests"] }))).toBe(
            "Runs Full suite when added, and Backend tests reads it while it's on",
        )
        expect(describeWorkflows(workflows({ starts: "Chromatic", readBy: ["Chromatic"] }))).toBe(
            "Runs Chromatic when added, and on later pushes while it's on",
        )
    })
})

describe("checksOf", () => {
    function check(name: string, workflow: string | null): PullRequestCheck {
        return { name, workflow, state: "passed", url: null }
    }

    it("finds a workflow's checks by the workflow they are filed under, or by its name", () => {
        const checks = [check("tests", "Full suite"), check("agentic review", null), check("tests", "Backend tests")]

        expect(checksOf(workflows(), checks)).toEqual([check("tests", "Full suite")])
        expect(checksOf(workflows({ starts: "Agentic review" }), checks)).toEqual([check("agentic review", null)])
    })
})
