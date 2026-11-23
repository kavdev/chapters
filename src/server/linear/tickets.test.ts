import { describe, expect, it } from "vitest"

import { numbersByTeam } from "./tickets"

describe("numbersByTeam", () => {
    it("gathers the numbers of ticket ids under their team's key", () => {
        expect(numbersByTeam(["ENG-4785", "WEB-12", "ENG-4806"])).toEqual(
            new Map([
                ["ENG", [4785, 4806]],
                ["WEB", [12]],
            ]),
        )
    })

    it("leaves out what is not a ticket id", () => {
        expect(numbersByTeam(["ENG-", "4785", "ENG-12a"])).toEqual(new Map())
    })
})
