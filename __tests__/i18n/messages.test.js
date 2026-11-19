import { describe, expect, it } from "vitest";
import { parse, TYPE } from "@formatjs/icu-messageformat-parser";

import en from "@/messages/en/index.js";
import vi from "@/messages/vi/index.js";
import untranslated from "@/messages/untranslated.json";

/** The two dictionaries stay in step: same keys, same ICU arguments, nothing empty or left in English. */

// Leaf paths ("course.lessons") mapped to their string.
const leaves = (node, prefix = "") => Object.entries(node).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return value && typeof value === "object" ? leaves(value, path) : [[path, value]];
});

// Argument and tag names used by a message, plural/select branches included.
const argumentsOf = (message) => {
    const names = new Set();
    const walk = (elements) => {
        for (const el of elements) {
            if (el.type === TYPE.tag) {
                names.add(`<${el.value}>`);
                walk(el.children);
            } else if (el.type !== TYPE.literal && el.type !== TYPE.pound) {
                names.add(el.value);
                for (const option of Object.values(el.options ?? {})) walk(option.value);
            }
        }
    };
    walk(parse(message));
    return [...names].sort();
};

describe("message dictionaries", () => {
    it("both locales have the same namespaces", () => {
        expect(Object.keys(vi).sort()).toEqual(Object.keys(en).sort());
    });

    // A stale entry would hide a key that is translated now, or one that no longer exists.
    it("lists only keys that exist and still match in messages/untranslated.json", () => {
        const enAll = new Map(leaves(en));
        const viAll = new Map(leaves(vi));
        for (const path of untranslated) {
            expect(enAll.has(path), path).toBe(true);
            expect(viAll.get(path), path).toBe(enAll.get(path));
        }
    });

    describe.each(Object.keys(en))("%s", (namespace) => {
        const enLeaves = new Map(leaves(en[namespace], namespace));
        const viLeaves = new Map(leaves(vi[namespace] ?? {}, namespace));

        it("has the same keys in en and vi", () => {
            expect([...viLeaves.keys()].sort()).toEqual([...enLeaves.keys()].sort());
        });

        it("uses the same ICU arguments in en and vi", () => {
            for (const [path, text] of enLeaves) {
                if (!viLeaves.has(path)) continue;
                expect(argumentsOf(viLeaves.get(path)), path).toEqual(argumentsOf(text));
            }
        });

        it("has no empty values", () => {
            for (const [path, text] of [...enLeaves, ...viLeaves]) {
                expect(typeof text === "string" && text.trim().length > 0, path).toBe(true);
            }
        });

        // Identical text is allowed only for the reviewed exceptions in messages/untranslated.json.
        it("translates every value that holds a word", () => {
            for (const [path, text] of enLeaves) {
                if (untranslated.includes(path) || !/\p{L}/u.test(text)) continue;
                expect(viLeaves.get(path), path).not.toBe(text);
            }
        });
    });
});
