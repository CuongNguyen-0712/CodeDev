import { describe, expect, it, vi } from "vitest";
import { retryRead } from "@/lib/retryRead";
import { ApiError } from "@/lib/error/apiError";
import { logAuthCause } from "@/lib/authAudit";

describe("retryRead", () => {
    it("returns the second attempt's value and reports the first failure", async () => {
        const first = new Error("socket closed");
        const run = vi.fn().mockRejectedValueOnce(first).mockResolvedValueOnce("row");
        const onRetry = vi.fn();
        await expect(retryRead(run, { delayMs: 0, onRetry })).resolves.toBe("row");
        expect(run).toHaveBeenCalledTimes(2);
        expect(onRetry).toHaveBeenCalledWith(first);
    });

    it("throws the second error after two failures", async () => {
        const run = vi.fn().mockRejectedValueOnce(new Error("a")).mockRejectedValueOnce(new Error("b"));
        await expect(retryRead(run, { delayMs: 0 })).rejects.toThrow("b");
        expect(run).toHaveBeenCalledTimes(2);
    });

    it("does not retry a failure that was already slow (a hung connect would only double the wait)", async () => {
        const run = vi.fn(() => new Promise((_, reject) => setTimeout(() => reject(new Error("connect timeout")), 30)));
        const onRetry = vi.fn();
        await expect(retryRead(run, { delayMs: 0, maxFirstMs: 10, onRetry })).rejects.toThrow("connect timeout");
        expect(run).toHaveBeenCalledTimes(1);
        expect(onRetry).not.toHaveBeenCalled();
    });

    it("does not retry an ApiError", async () => {
        const run = vi.fn().mockRejectedValue(new ApiError("nope", 404));
        await expect(retryRead(run, { delayMs: 0 })).rejects.toMatchObject({ status: 404 });
        expect(run).toHaveBeenCalledTimes(1);
    });
});

describe("logAuthCause", () => {
    it("logs stage, name, code and message only", () => {
        const spy = vi.spyOn(console, "error").mockImplementation(() => {});
        logAuthCause("actor", Object.assign(new Error("terminated"), { code: "57P01", detail: "secret row" }));
        expect(spy).toHaveBeenCalledWith("[auth] unavailable", { stage: "actor", name: "Error", code: "57P01", message: "terminated" });
        spy.mockRestore();
    });

    it("blanks the quoted values a pg message can carry", () => {
        const spy = vi.spyOn(console, "error").mockImplementation(() => {});
        logAuthCause("actor", Object.assign(new Error('invalid input syntax for type bigint: "01KWMG0N9B"'), { code: "22P02" }));
        expect(spy).toHaveBeenCalledWith("[auth] unavailable", expect.objectContaining({ message: 'invalid input syntax for type bigint: "…"' }));
        spy.mockRestore();
    });

    it("adds the network cause code a Neon HTTP error hides in sourceError", () => {
        const spy = vi.spyOn(console, "error").mockImplementation(() => {});
        const neon = Object.assign(new Error("Error connecting to database: TypeError: fetch failed"), {
            name: "NeonDbError",
            sourceError: Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } }),
        });
        logAuthCause("session_check", neon);
        expect(spy).toHaveBeenCalledWith("[auth] unavailable", expect.objectContaining({ name: "NeonDbError", cause: "ECONNRESET" }));
        spy.mockRestore();
    });
});
