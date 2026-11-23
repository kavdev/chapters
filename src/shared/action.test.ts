import { describe, expect, it } from "vitest"

import { actionsForRepository, fillCommand, type RegisteredAction } from "./action"

function actionOf(name: string, repository: string | null): RegisteredAction {
    return { name, label: name, command: `/${name}`, description: null, stage: null, repository }
}

describe("fillCommand", () => {
    it("fills in what it names and leaves other braces as they were typed", () => {
        const values = { number: "12", branch: "feature/x", base: "main", url: "https://github.com/o/n/pull/12" }

        expect(fillCommand("/land {number} {branch}..{base} {url} {title}", values)).toBe(
            "/land 12 feature/x..main https://github.com/o/n/pull/12 {title}",
        )
    })
})

describe("actionsForRepository", () => {
    it("keeps those for every repository and the repository's own, which stand in for ones of the same name", () => {
        const actions = [
            actionOf("land", null),
            actionOf("review", null),
            actionOf("land", "owner/name"),
            actionOf("deploy", "owner/other"),
        ]

        expect(actionsForRepository(actions, "Owner/Name")).toEqual([
            actionOf("review", null),
            actionOf("land", "owner/name"),
        ])
        expect(actionsForRepository(actions, "owner/elsewhere")).toEqual([
            actionOf("land", null),
            actionOf("review", null),
        ])
    })
})
