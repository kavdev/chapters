import { describe, expect, it } from "vitest"

import { checkStateOf, conversationOf, latestChecks, linearReviewUrlOf, type RawCheck } from "./pullRequest"

describe("checkStateOf", () => {
    it("reads a check run by its conclusion once it has finished", () => {
        expect(checkStateOf({ status: "COMPLETED", conclusion: "SUCCESS" })).toBe("passed")
        expect(checkStateOf({ status: "COMPLETED", conclusion: "CANCELLED" })).toBe("failed")
        expect(checkStateOf({ status: "COMPLETED", conclusion: "SKIPPED" })).toBe("skipped")
    })

    it("counts a check run without a conclusion as running", () => {
        expect(checkStateOf({ status: "IN_PROGRESS", conclusion: "" })).toBe("pending")
        expect(checkStateOf({ status: "QUEUED", conclusion: null })).toBe("pending")
    })

    it("reads a commit status by its state", () => {
        expect(checkStateOf({ context: "ci/build", state: "SUCCESS" })).toBe("passed")
        expect(checkStateOf({ context: "ci/build", state: "PENDING" })).toBe("pending")
        expect(checkStateOf({ context: "ci/build", state: "ERROR" })).toBe("failed")
    })
})

function run(workflow: string, name: string, conclusion: string, startedAt: string): RawCheck {
    return { name, conclusion, startedAt, checkSuite: { workflowRun: { workflow: { name: workflow } } } }
}

describe("latestChecks", () => {
    it("keeps the newest run of a check and drops the runs it replaced", () => {
        const cancelled = run("CI", "Tests", "CANCELLED", "2026-11-23T04:29:40Z")
        const rerun = run("CI", "Tests", "SUCCESS", "2026-11-23T04:30:51Z")

        expect(latestChecks([cancelled, rerun])).toEqual([rerun])
        expect(latestChecks([rerun, cancelled])).toEqual([rerun])
    })

    it("keeps checks of the same name apart when they belong to different workflows", () => {
        const checks = [
            run("CI", "build", "SUCCESS", "2026-11-23T04:29:40Z"),
            run("Release", "build", "SUCCESS", "2026-11-23T04:30:51Z"),
        ]

        expect(latestChecks(checks)).toEqual(checks)
    })
})

describe("conversationOf", () => {
    const comment = { author: { login: "sam" }, body: "/approve", createdAt: "2026-11-23T05:35:02Z", url: "comment" }
    const review = (state: string, body: string, submittedAt: string | null) => ({
        author: { login: "acmecorp-ci" },
        body,
        state,
        submittedAt,
    })

    const BOTS = new Set(["acmecorp-ci"])

    it("puts a review among the comments by its time, with its verdict and whether a bot wrote it", () => {
        const conversation = conversationOf([comment], [review("APPROVED", "Approved.", "2026-11-23T05:35:12Z")], BOTS)

        expect(conversation.map((entry) => [entry.author, entry.verdict, entry.isBot])).toEqual([
            ["sam", null, false],
            ["acmecorp-ci", "approved", true],
        ])
    })

    it("leaves out a review that says nothing of its own, and one not submitted yet", () => {
        const reviews = [review("COMMENTED", "", "2026-11-23T05:00:00Z"), review("PENDING", "Draft.", null)]

        expect(conversationOf([], reviews, BOTS)).toEqual([])
    })

    it("keeps an approval that has no text", () => {
        expect(conversationOf([], [review("APPROVED", "", "2026-11-23T05:00:00Z")], BOTS)).toHaveLength(1)
    })
})

describe("linearReviewUrlOf", () => {
    const bots = new Set(["linear-code"])
    const comment = (login: string, body: string) => ({ author: { login }, body, createdAt: "", url: "" })
    const stacked = comment(
        "linear-code",
        "Stack: [below](https://linear.app/team/review/fixed-the-dates-9a47f725cd95)\n" +
            "[Review in Linear](https://linear.app/team/review/fixed-the-weekday-d06043d1ec16?openGuide=true)",
    )

    it("takes the review the bot links with its guide open, not another one of the stack", () => {
        expect(linearReviewUrlOf([stacked], bots)).toBe(
            "https://linear.app/team/review/fixed-the-weekday-d06043d1ec16",
        )
    })

    it("only believes the bot", () => {
        const pasted = comment("someone", "https://linear.app/team/review/elsewhere-123456789abc?openGuide=true")

        expect(linearReviewUrlOf([pasted], bots)).toBeNull()
    })
})
