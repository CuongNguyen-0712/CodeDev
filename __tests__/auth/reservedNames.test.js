import { afterAll, describe, expect, it } from "vitest";

import { SignUpSchema, SignUpStep1Schema, SignUpStep2Schema, SignInSchema, UpdateInfoSchema, isReservedEmail, isReservedUsername } from "@/lib/definition";

/**
 * Erased accounts are named `deleted_<random>` with an email on the reserved .invalid TLD (accountPurgeDb.anonymizeUser).
 * New accounts and email changes may take neither form, so nobody can squat a tombstone name (audit B5-1 review).
 */
const signUp = { surname: "A", name: "B", email: "a@example.com", username: "alice", password: "password-1", re_password: "password-1" };
const issues = (schema, data) => {
    const result = schema.safeParse(data);
    return result.success ? [] : result.error.issues.map((issue) => issue.message);
};

describe("reserved usernames and emails", () => {
    it("recognises the tombstone forms, case-insensitively", () => {
        expect(["deleted_abc", "DELETED_x", " Deleted_1 "].every(isReservedUsername)).toBe(true);
        expect(["deleted", "undeleted_x", "deleted-x", "alice"].some(isReservedUsername)).toBe(false);
        expect(["x@invalid", "x@test.invalid", "X@Foo.INVALID"].every(isReservedEmail)).toBe(true);
        expect(["x@invalid.com", "x@example.com", "invalid@example.com"].some(isReservedEmail)).toBe(false);
    });

    it("sign-up refuses a deleted_ username and a .invalid email", () => {
        expect(issues(SignUpSchema, signUp)).toEqual([]);
        expect(issues(SignUpSchema, { ...signUp, username: "deleted_0123456789abcdef" })).toContain("validation.usernameReserved");
        expect(issues(SignUpStep2Schema, { username: "Deleted_x", password: "password-1", re_password: "password-1" })).toContain("validation.usernameReserved");
        expect(issues(SignUpSchema, { ...signUp, email: "deleted-abc@mail.invalid" })).toContain("validation.emailReserved");
        expect(issues(SignUpStep1Schema, { surname: "A", name: "B", email: "me@x.invalid" })).toContain("validation.emailReserved");
    });

    it("sign-in still accepts any username (an older account may carry one)", () => {
        expect(issues(SignInSchema, { username: "deleted_old", password: "password-1" })).toEqual([]);
    });

    it("an email change in Settings refuses a .invalid email", () => {
        expect(issues(UpdateInfoSchema, { surname: "A", name: "B", email: "me@x.invalid" })).toContain("validation.emailReserved");
    });
});

const hasDb = Boolean(process.env.DATABASE_URL);
const TAG = `vt-reserved-${Date.now().toString(36)}`;

describe.skipIf(!hasDb)("OAuth sign-up never hands out a deleted_ username (migration 039)", () => {
    let sql;

    afterAll(async () => {
        if (sql) await sql(`DELETE FROM identity.users WHERE public_id LIKE $1`, [`${TAG}%`]);
    });

    it("prefixes a provider login that starts with deleted_", async () => {
        ({ sql } = await import("@/lib/db"));
        const { generateSonyflake } = await import("@/lib/sonyflake");
        const res = await sql(`SELECT * FROM sign_in_with_provider($1, $2, $3, $4, NULL, 'github', $5, 'A', 'B')`,
            [String(generateSonyflake()), TAG, `deleted_${TAG}`, `${TAG}@example.com`, `gh-${TAG}`]);
        expect(res.rows[0]).toMatchObject({ result: "created", username: `u_deleted_${TAG}` });
    });
});
