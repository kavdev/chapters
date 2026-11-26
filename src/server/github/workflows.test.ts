import { describe, expect, it } from "vitest"

import { labelWorkflowsOf, takesLabelOff } from "./workflows"

const FULL_SUITE = `name: Full suite

# Adding the \`full suite\` label runs the whole backend suite. github.event.label.name == 'not this one'
on:
    pull_request:
        types: [labeled]

jobs:
    full-suite:
        if: github.event.label.name == 'full suite'
        uses: ./.github/workflows/backend-tests.yml
`

const BACKEND_TESTS = `name: Backend tests

on:
    workflow_call:

jobs:
    tests:
        env:
            FULL_SUITE: \${{ inputs.full_suite || contains(github.event.pull_request.labels.*.name, 'full suite') }}
`

const AGENTIC_REVIEW = `name: Agentic review

on:
    pull_request:
        types: [labeled]

jobs:
    review:
        if: github.event.label.name == 'agentic review' && github.event.pull_request.draft == false
        steps:
            - name: Take the label off
              run: gh api --method DELETE "repos/$GITHUB_REPOSITORY/issues/$PR_NUMBER/labels/agentic%20review"
`

const CHROMATIC = `name: Chromatic

on:
    pull_request:
        types: [labeled, opened, synchronize]

jobs:
    deploy:
        if: >-
            github.event.action == 'labeled' && github.event.label.name == 'ds review'
            || github.event.action != 'labeled' && contains(github.event.pull_request.labels.*.name, 'ds review')
`

describe("labelWorkflowsOf", () => {
    it("finds what adding each label runs, and which workflows read it while it is on", () => {
        const found = labelWorkflowsOf([
            { path: ".github/workflows/full-suite.yml", text: FULL_SUITE },
            { path: ".github/workflows/backend-tests.yml", text: BACKEND_TESTS },
            { path: ".github/workflows/agentic-review.yml", text: AGENTIC_REVIEW },
            { path: ".github/workflows/chromatic.yml", text: CHROMATIC },
        ])

        expect(Object.fromEntries(found)).toEqual({
            "full suite": {
                starts: "Full suite",
                file: "full-suite.yml",
                takesItselfOff: false,
                readBy: ["Backend tests"],
            },
            "agentic review": {
                starts: "Agentic review",
                file: "agentic-review.yml",
                takesItselfOff: true,
                readBy: [],
            },
            "ds review": { starts: "Chromatic", file: "chromatic.yml", takesItselfOff: false, readBy: ["Chromatic"] },
        })
    })

    it("leaves out a label tested for in a workflow that does not run on a label being added", () => {
        const pushOnly = FULL_SUITE.replace("types: [labeled]", "types: [opened, synchronize, unlabeled]")

        expect(labelWorkflowsOf([{ path: "full-suite.yml", text: pushOnly }]).size).toBe(0)
    })
})

describe("takesLabelOff", () => {
    it("knows a label taken off through the API, the GitHub CLI or a script", () => {
        expect(takesLabelOff(AGENTIC_REVIEW, "agentic review")).toBe(true)
        expect(takesLabelOff(`run: gh pr edit "$URL" --remove-label "full suite"`, "full suite")).toBe(true)
        expect(takesLabelOff(`script: github.rest.issues.removeLabel({ name: 'full suite' })`, "full suite")).toBe(
            true,
        )
        expect(takesLabelOff(FULL_SUITE, "full suite")).toBe(false)
    })
})
