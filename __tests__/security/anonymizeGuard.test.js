import { describe, expect, it } from "vitest";

import { anonymizeRefusal, NOT_PRODUCTION_FLAG } from "@/scripts/anonymizeGuard.mjs";

/** B5-7: db:anonymize refuses a non-local database without the flag, whether or not .env.production exists. */
const refusal = (targetUrl, args = [], productionUrl) => anonymizeRefusal({ targetUrl, productionUrl, args });

describe("db:anonymize production guard", () => {
    it.each(["postgres://u:p@localhost:5432/codedev", "postgres://u:p@127.0.0.1/x", "postgres://u:p@[::1]:5432/x", "postgres://u:p@postgres:5432/x"])(
        "allows local target %s",
        (url) => expect(refusal(url)).toBeNull()
    );

    it("refuses a remote host with no .env.production on the machine", () => {
        expect(refusal("postgres://u:p@ep-cool-123.us-east-2.aws.neon.tech/neondb")).toMatch(/not local/);
    });

    it("refuses a remote host when --yes is the only flag", () => {
        expect(refusal("postgres://u:p@ep-1.neon.tech/db", ["--yes"])).toMatch(/not local/);
    });

    it("allows a remote host with the explicit flag", () => {
        expect(refusal("postgres://u:p@ep-1.neon.tech/db", [NOT_PRODUCTION_FLAG])).toBeNull();
    });

    it("still refuses the production host even with the flag", () => {
        const prod = "postgres://u:p@ep-1-pooler.neon.tech/db";
        expect(refusal("postgres://u:p@ep-1.neon.tech/db", [NOT_PRODUCTION_FLAG], prod)).toMatch(/production/);
    });

    it("refuses a missing URL", () => expect(refusal(undefined)).toMatch(/DATABASE_URL/));
});
