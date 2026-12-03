import { describe, expect, it } from "vitest";

import { SignUpSchema, SignUpStep1Schema, UpdateInfoSchema } from "@/lib/definition";

// Sign-up and profile schemas cap surname and name at profile.info's varchar(30) and email at 254 (RFC 5321), audit B4-L1.
const valid = { surname: "Nguyen", name: "An", email: "an@example.com", username: "an", password: "password1", re_password: "password1", phone: "0123456789" };
const messages = (schema, data) => (schema.safeParse(data).error?.issues ?? []).map((issue) => `${issue.path.join(".")}:${issue.message}`);

describe.each([["SignUpSchema", SignUpSchema], ["SignUpStep1Schema", SignUpStep1Schema], ["UpdateInfoSchema", UpdateInfoSchema]])("%s", (_, schema) => {
    it("accepts the longest allowed values", () => {
        const email = `${"a".repeat(64)}@${"b".repeat(185)}.com`; // 254
        expect(messages(schema, { ...valid, surname: "s".repeat(30), name: "n".repeat(30), email })).toEqual([]);
    });

    it("refuses a surname or name over 30 characters and an email over 254, one message each", () => {
        expect(messages(schema, { ...valid, surname: "s".repeat(31) })).toEqual(["surname:validation.surnameMax"]);
        expect(messages(schema, { ...valid, name: "n".repeat(31) })).toEqual(["name:validation.nameMax"]);
        expect(messages(schema, { ...valid, email: `${"a".repeat(64)}@${"b".repeat(186)}.com` })).toEqual(["email:validation.emailMax"]);
    });
});
