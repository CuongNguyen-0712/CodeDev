import { afterEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { toast } from "sonner";

import { notify } from "@/components/ui/alert";

const root = path.resolve(__dirname, "..", "..");

// Sonner defers dismissals to the next frame; the node test environment has no rAF.
globalThis.requestAnimationFrame ??= (callback) => setTimeout(callback, 0);
const nextFrame = () => new Promise((resolve) => setTimeout(resolve, 5));

afterEach(async () => {
    toast.dismiss();
    await nextFrame();
});

describe("notify (useApp().showAlert)", () => {
    it("maps status codes onto toast types", () => {
        notify(200, "saved");
        notify(0, "info");
        notify(500, "boom");
        notify(409, "conflict");
        const types = toast.getToasts().map((t) => [t.title, t.type]);
        expect(types).toEqual([["saved", "success"], ["info", "info"], ["boom", "error"], ["conflict", "warning"]]);
    });

    it("distinguishes server failures from a saved announcement awaiting confirmation", () => {
        notify(502, "Upload failed");
        notify(503, "Announcement saved", { severity: "warning", description: "Queue receipt unconfirmed" });
        const [failure, partial] = toast.getToasts();
        expect(failure.type).toBe("error");
        expect(partial).toMatchObject({ type: "warning", title: "Announcement saved", description: "Queue receipt unconfirmed" });
    });

    it("clears a previous preview when a request replaces the same conversation toast", () => {
        notify(0, "Ada", { id: "chat", description: "Private message", preview: true });
        notify(0, "New message request", { id: "chat" });
        expect(toast.getToasts()).toHaveLength(1);
        expect(toast.getToasts()[0].description).toBeUndefined();
    });

    it("themes reward, rank, achievement and message toasts by kind", () => {
        notify(200, "+20 points · +50 EXP", { kind: "reward", description: "Lesson completed" });
        notify(200, "Gold on the weekly board", { kind: "rank" });
        notify(0, "Ada", { kind: "message", image: null, callback: () => { } });
        notify(0, "New message request", { kind: "message" });
        notify(200, "Saved");
        const [reward, rank, message, request, plain] = toast.getToasts();
        expect(reward).toMatchObject({ type: "success", className: "toast-kind-reward", duration: 6500, description: "Lesson completed" });
        expect(rank).toMatchObject({ className: "toast-kind-rank", duration: 6000 });
        expect(message).toMatchObject({ type: "info", className: "toast-kind-message", duration: 8000 });
        // A sender gets an avatar (initials without a photo); an anonymous request the chat icon.
        expect(message.icon.props).toMatchObject({ name: "Ada", image: null });
        expect(request.icon.props.name).toBeUndefined();
        expect(plain.className).toBeUndefined();
        expect(plain.icon).toBeUndefined();
    });

    it("sends what the user did to the feedback zone and what happens to them to the activity zone", () => {
        notify(200, "Saved");
        notify(500, "boom");
        notify(200, "+5 points", { kind: "reward" });
        notify(0, "Ada", { kind: "message" });
        expect(toast.getToasts().map((t) => t.toasterId)).toEqual(["feedback", "feedback", "activity", "activity"]);
    });

    it("has one stack on a phone: every toast goes to feedback", () => {
        globalThis.window = { matchMedia: () => ({ matches: true }) };
        try {
            notify(200, "+5 points", { kind: "reward" });
            expect(toast.getToasts()[0].toasterId).toBe("feedback");
        } finally { delete globalThis.window; }
    });

    it("keeps errors up longer than confirmations", () => {
        notify(500, "boom");
        notify(200, "ok");
        expect(toast.getToasts().map((t) => t.duration)).toEqual([8000, 4000]);
    });

    it("ignores empty messages", () => {
        notify(200, "   ");
        notify(200, undefined);
        expect(toast.getToasts()).toHaveLength(0);
    });

    it("collapses repeats of one event that carry the same id", () => {
        notify(200, "Challenge passed: +30 points", { id: "challenge-passed:42" });
        notify(200, "Challenge passed: +30 points", { id: "challenge-passed:42" });
        notify(200, "Challenge passed: +30 points", { id: "challenge-passed:43" });
        expect(toast.getToasts().map((t) => t.id)).toEqual(["challenge-passed:42", "challenge-passed:43"]);
    });

    it("labels a callback action Continue by default, or with actionLabel", () => {
        const go = () => { };
        notify(0, "a", { callback: go });
        notify(0, "b", { callback: go, actionLabel: "Open" });
        expect(toast.getToasts().map((t) => t.action?.label)).toEqual(["Continue", "Open"]);
    });

    it("keeps separate events with the same text apart when they have no id", () => {
        notify(200, "Saved");
        notify(200, "Saved");
        expect(toast.getToasts()).toHaveLength(2);
    });

    it("supports description in options or as message object", () => {
        notify(200, "Profile updated", { description: "Your changes have been saved." });
        notify(200, { title: "Level up!", description: "You reached Level 5." });
        const toasts = toast.getToasts();
        expect(toasts.map((t) => [t.title, t.description])).toEqual([
            ["Profile updated", "Your changes have been saved."],
            ["Level up!", "You reached Level 5."]
        ]);
    });

    it("passes a custom icon (e.g. user avatar) through to the toast options", () => {
        const dummyAvatar = { type: "avatar", props: { src: "user.jpg" } };
        notify(0, "Ada Lovelace", { description: "Hello", icon: dummyAvatar });
        const t = toast.getToasts().find((item) => item.title === "Ada Lovelace");
        expect(t?.icon).toBe(dummyAvatar);
    });

    it("a dismissed toast is gone from the store (its timer can no longer fire)", async () => {
        const id = notify(200, "bye");
        toast.dismiss(id);
        await nextFrame();
        expect(toast.getToasts()).toHaveLength(0);
    });
});

describe("toast region lifecycle", () => {
    // The bug: Sonner replays every active toast to each Toaster that subscribes, and every
    // remount restarts its timer. This is the behaviour that made per-layout Toasters re-show
    // a toast after each navigation, so the app must mount exactly one Toaster.
    it("a newly mounted Toaster is handed the still-active toasts (why remounting replays them)", () => {
        notify(200, "still active");
        const replayed = toast.getToasts();
        expect(replayed.map((t) => t.title)).toEqual(["still active"]);
    });

    it("renders the toast region exactly once, in the root providers", () => {
        const sources = [];
        const walk = (dir) => {
            for (const entry of fs.readdirSync(path.join(root, dir), { withFileTypes: true })) {
                const rel = path.join(dir, entry.name);
                if (entry.isDirectory()) walk(rel);
                else if (/\.(jsx?|tsx?)$/.test(entry.name)) sources.push(rel);
            }
        };
        ["app", "components", "contexts", "hooks"].forEach(walk);

        const mounts = sources.filter((file) => /<(AppToaster|Toaster|AlertPush)\b/.test(fs.readFileSync(path.join(root, file), "utf8")));
        // components/ui/alert.jsx defines AppToaster (it renders the shadcn Toaster); providers mounts it.
        expect(mounts.map((f) => f.split(path.sep).join("/")).sort()).toEqual(["components/ui/alert.jsx", "contexts/providers.jsx"]);
        expect(fs.readFileSync(path.join(root, "contexts/providers.jsx"), "utf8").match(/<AppToaster\b/g)).toHaveLength(1);
    });
});
