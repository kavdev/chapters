import { describe, expect, it } from "vitest"

import type { Label } from "../../../shared/label"

import { isShownOn, shownLabels, type LabelEditState } from "./labelEdits"

function label(name: string): Label {
    return { name, color: "000000", description: "" }
}

function namesAndStates(applied: string[], edits: LabelEditState[]): string[] {
    return shownLabels(applied.map(label), edits, label).map((shown) => `${shown.label.name}:${shown.state}`)
}

describe("shownLabels", () => {
    it("shows a label being added after GitHub's, and one being removed in its place", () => {
        const edits: LabelEditState[] = [
            { edit: { kind: "add", name: "full suite" }, reason: null },
            { edit: { kind: "remove", name: "python" }, reason: null },
        ]

        expect(namesAndStates(["python", "javascript"], edits)).toEqual([
            "python:writing",
            "javascript:on",
            "full suite:writing",
        ])
    })

    it("changes a group's label in its place while the change is written", () => {
        const edits: LabelEditState[] = [
            { edit: { kind: "change", name: "review: not safe", from: ["review: safe"] }, reason: null },
        ]

        expect(namesAndStates(["dependencies", "review: safe", "javascript"], edits)).toEqual([
            "dependencies:on",
            "review: not safe:writing",
            "javascript:on",
        ])
    })

    it("leaves GitHub's labels as they are when a change is refused, and shows the refused one after them", () => {
        const edits: LabelEditState[] = [
            { edit: { kind: "change", name: "review: not safe", from: ["review: safe"] }, reason: "No access." },
        ]

        expect(namesAndStates(["review: safe", "javascript"], edits)).toEqual([
            "review: safe:on",
            "javascript:on",
            "review: not safe:refused",
        ])
    })

    it("counts a label as on when GitHub has it or it is on its way, and not while it is being removed", () => {
        const edits: LabelEditState[] = [
            { edit: { kind: "add", name: "security" }, reason: "No access." },
            { edit: { kind: "add", name: "full suite" }, reason: null },
            { edit: { kind: "remove", name: "python" }, reason: null },
            { edit: { kind: "remove", name: "javascript" }, reason: "No access." },
        ]
        const shown = shownLabels(["python", "javascript"].map(label), edits, label)

        expect(Object.fromEntries(shown.map((each) => [each.label.name, isShownOn(each)]))).toEqual({
            python: false,
            javascript: true,
            security: false,
            "full suite": true,
        })
    })
})
