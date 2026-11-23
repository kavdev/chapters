import { describe, expect, it } from "vitest"

import { isRefChange } from "./watch"

describe("isRefChange", () => {
    it("reacts to a branch, a remote branch and the packed refs", () => {
        expect(isRefChange("refs/heads/feature/x")).toBe(true)
        expect(isRefChange("refs/remotes/origin/main")).toBe(true)
        expect(isRefChange("packed-refs")).toBe(true)
    })

    it("reacts to the reflogs, which is the signal that keeps arriving after a ref file was replaced", () => {
        expect(isRefChange("logs/HEAD")).toBe(true)
        expect(isRefChange("logs/refs/heads/feature/x")).toBe(true)
    })

    it("reacts to HEAD, in the main checkout and in a worktree", () => {
        expect(isRefChange("HEAD")).toBe(true)
        expect(isRefChange("worktrees/feature-x/HEAD")).toBe(true)
        expect(isRefChange("worktrees/feature-x/logs/HEAD")).toBe(true)
    })

    it("ignores objects, the index and lock files", () => {
        expect(isRefChange("objects/ab/cdef")).toBe(false)
        expect(isRefChange("index")).toBe(false)
        expect(isRefChange("refs/heads/feature/x.lock")).toBe(false)
        expect(isRefChange("worktrees/feature-x/index")).toBe(false)
    })

    it("reacts when the watcher gives no path, since anything may have changed", () => {
        expect(isRefChange(null)).toBe(true)
    })
})
