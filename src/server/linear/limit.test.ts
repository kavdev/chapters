import { describe, expect, it } from "vitest"

import { isLinearLimit } from "./limit"

describe("isLinearLimit", () => {
    it("knows a reached limit by its status, its code or its words", () => {
        expect(isLinearLimit(429, undefined)).toBe(true)
        expect(isLinearLimit(400, [{ message: "Too many requests", extensions: { code: "RATELIMITED" } }])).toBe(true)
        expect(
            isLinearLimit(400, [{ message: "Rate limit exceeded. Only 5000 requests are allowed per 1 hour." }]),
        ).toBe(true)
    })

    it("does not take another refusal for one", () => {
        expect(isLinearLimit(400, [{ message: "Entity not found: Issue" }])).toBe(false)
        expect(isLinearLimit(200, undefined)).toBe(false)
    })
})
