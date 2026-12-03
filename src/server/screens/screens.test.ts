import { describe, expect, it } from "vitest"

import { SCREEN_IMAGE_PATH } from "./files"
import { parseLoginCookies, parseRecipe } from "./recipe"
import { canOverlay, describeStep, type ScreenPair, type ScreenShot } from "../../shared/screens"

import { describeStop, isScreenChanged, locate, screensPlanSchema, type LocatorSource } from "./steps"

describe("parseRecipe", () => {
    it("fills in what a short recipe leaves out", () => {
        const recipe = parseRecipe(JSON.stringify({ start: "npm start", ready: { path: "/" } }), "recipe.json")

        expect(recipe).toMatchObject({
            start: "npm start",
            ready: { path: "/", timeoutSeconds: 300 },
            viewports: { desktop: { width: 1280, height: 800 }, phone: { width: 390, height: 844 } },
            deviceScaleFactor: 2,
            hideSelectors: [],
            notes: "",
        })
        expect(recipe.setup).toBeUndefined()
    })

    it("keeps the size a recipe gives one viewport and fills in the other", () => {
        const text = JSON.stringify({
            start: "npm start",
            ready: { path: "/" },
            viewports: { desktop: { width: 1440, height: 900 } },
        })

        expect(parseRecipe(text, "recipe.json").viewports).toEqual({
            desktop: { width: 1440, height: 900 },
            phone: { width: 390, height: 844 },
        })
    })

    it("names the file and each field that is wrong", () => {
        expect(() => parseRecipe(JSON.stringify({ ready: { path: "auth" } }), "/x/recipe.json")).toThrow(
            /\/x\/recipe\.json.*start.*ready\.path/,
        )
    })

    it("says when the file is not JSON at all", () => {
        expect(() => parseRecipe("{ start: ", "recipe.json")).toThrow(/not valid JSON/)
    })
})

describe("parseLoginCookies", () => {
    it("reads the array from the last lines, after whatever the command printed first", () => {
        const output = 'Warning: something\n[{"name": "sessionid", "value": "abc", "httpOnly": true}]\n'

        expect(parseLoginCookies(output)).toEqual([{ name: "sessionid", value: "abc" }])
    })

    it("refuses output with no array of cookies", () => {
        expect(() => parseLoginCookies("logged in")).toThrow(/no JSON array/)
        expect(() => parseLoginCookies('[{"value": "abc"}]')).toThrow(/name, value/)
    })
})

describe("locate", () => {
    /** Stands in for a page, and says how it was asked. */
    const page: LocatorSource<string> = {
        getByRole: (role, options) => ({ first: () => `role ${role} ${options.name}` }),
        getByText: (text) => ({ first: () => `text ${text}` }),
        locator: (selector) => ({ first: () => `selector ${selector}` }),
    }

    it("finds an element by role and name, by text, or by selector", () => {
        expect(locate(page, { role: "button", name: "Reschedule" })).toBe("role button Reschedule")
        expect(locate(page, { text: "No jobs yet" })).toBe("text No jobs yet")
        expect(locate(page, { selector: "#job-42" })).toBe("selector #job-42")
    })

    it("says what a step was doing, for the message when it fails", () => {
        expect(describeStep({ action: "click", target: { role: "button", name: "Save" } })).toBe(
            "click the button “Save”",
        )
        expect(describeStep({ action: "press", key: "Escape" })).toBe("press Escape")
    })

    it("says where a side stopped: at an element that is not there, or at one it could not use", () => {
        const click = { action: "click", target: { role: "button", name: "Create recall" } } as const

        expect(describeStop(2, click, true)).toBe("Stopped before step 2: there is no button “Create recall” here.")
        expect(describeStop(2, click, false)).toBe(
            "Stopped before step 2: could not click the button “Create recall”.",
        )
        expect(describeStop(1, { action: "press", key: "Escape" }, false)).toBe(
            "Stopped before step 1: could not press Escape.",
        )
    })
})

describe("screensPlanSchema", () => {
    it("takes Claude's answer with every kind of step", () => {
        const plan = {
            summary: "The job card shows its status in colour.",
            screens: [
                {
                    title: "Job card, expanded",
                    description: "The status badge is new.",
                    path: "/jobs/",
                    viewport: "phone",
                    steps: [
                        { action: "click", target: { role: "button", name: "Expand" } },
                        { action: "fill", target: { selector: "input[name=q]" }, value: "pump" },
                        { action: "press", key: "Enter" },
                        { action: "waitFor", target: { text: "Pump repair" } },
                    ],
                    capture: { selector: ".job-card", fullPage: false },
                },
            ],
        }

        expect(screensPlanSchema.parse(plan)).toEqual(plan)
    })

    it("refuses a path with a host and more screens than are taken", () => {
        const screen = {
            title: "Home",
            description: "",
            path: "http://localhost/",
            viewport: "desktop",
            steps: [],
            capture: { selector: null, fullPage: false },
        }

        expect(screensPlanSchema.safeParse({ summary: "", screens: [screen] }).success).toBe(false)
        const many = Array.from({ length: 7 }, () => ({ ...screen, path: "/" }))
        expect(screensPlanSchema.safeParse({ summary: "", screens: many }).success).toBe(false)
    })
})

describe("isScreenChanged", () => {
    const image = new Uint8Array([1, 2, 3])

    it("counts two equal screenshots as unchanged and two different ones as changed", () => {
        expect(isScreenChanged(image, new Uint8Array([1, 2, 3]))).toBe(false)
        expect(isScreenChanged(image, new Uint8Array([1, 2, 4]))).toBe(true)
    })

    it("counts a side that failed as changed", () => {
        expect(isScreenChanged(null, image)).toBe(true)
        expect(isScreenChanged(image, null)).toBe(true)
        expect(isScreenChanged(null, null)).toBe(true)
    })
})

describe("canOverlay", () => {
    const screenshot = { image: "/screens/run/1-after.png", width: 400, height: 300 }
    const pairOf = (before: ScreenShot, after: ScreenShot): ScreenPair => ({
        title: "Home",
        description: "",
        path: "/",
        viewport: "desktop",
        steps: [],
        capture: null,
        before,
        after,
        isChanged: true,
    })

    it("lays one over the other for two screenshots of one size, one that stopped short among them", () => {
        const stopped = { status: "stopped", ...screenshot, reason: "Stopped before step 1." } as const

        expect(canOverlay(pairOf({ status: "captured", ...screenshot }, { status: "captured", ...screenshot }))).toBe(
            true,
        )
        expect(canOverlay(pairOf(stopped, { status: "captured", ...screenshot }))).toBe(true)
    })

    it("does not when a side is missing or the sizes differ", () => {
        const taller = { status: "captured", ...screenshot, height: 420 } as const

        expect(canOverlay(pairOf({ status: "failed", error: "" }, { status: "captured", ...screenshot }))).toBe(false)
        expect(canOverlay(pairOf({ status: "captured", ...screenshot }, taller))).toBe(false)
    })
})

describe("SCREEN_IMAGE_PATH", () => {
    const runId = "0b6e9f2c-3f1a-4c55-9d1e-2b7f8a9c0d1e"

    it("matches a screenshot of a run", () => {
        expect(SCREEN_IMAGE_PATH.exec(`/screens/${runId}/2-after.png`)?.slice(1)).toEqual([runId, "2-after.png"])
    })

    it("matches nothing that could leave a run's directory", () => {
        expect(SCREEN_IMAGE_PATH.test(`/screens/${runId}/../app.log`)).toBe(false)
        expect(SCREEN_IMAGE_PATH.test(`/screens/../${runId}/1-after.png`)).toBe(false)
        expect(SCREEN_IMAGE_PATH.test(`/screens/${runId}/app.pid`)).toBe(false)
        expect(SCREEN_IMAGE_PATH.test(`/screens/${runId}/1-after.png/x`)).toBe(false)
    })
})
