import { describe, expect, it } from "vitest"

import { parseLoginCookies, parseRecipe } from "./recipe"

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
