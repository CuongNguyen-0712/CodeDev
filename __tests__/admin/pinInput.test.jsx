// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import PinInput, { digitsOnly } from "@/components/admin/ui/pinInput";
import CodeForm from "@/components/admin/mfa/codeForm";

afterEach(cleanup);

function Controlled({ onComplete, disabled }) {
    const [value, setValue] = useState("");
    return (
        <>
            <label htmlFor="c">Code</label>
            <PinInput id="c" value={value} onChange={setValue} onComplete={onComplete} disabled={disabled} />
        </>
    );
}

describe("digitsOnly", () => {
    it("keeps digits only", () => expect(digitsOnly("12a 3-456", 6)).toBe("123456"));
    it("cuts to length", () => expect(digitsOnly("1234567", 6)).toBe("123456"));
});

describe("PinInput", () => {
    it("pasting '123 456' completes once", () => {
        const onComplete = vi.fn();
        render(<Controlled onComplete={onComplete} />);
        const input = screen.getByLabelText("Code");
        fireEvent.change(input, { target: { value: "123 456" } });
        expect(input.value).toBe("123456");
        expect(onComplete).toHaveBeenCalledTimes(1);
        expect(onComplete).toHaveBeenCalledWith("123456");
    });

    it("lets the browser accept a pasted '123-456' whole (no maxlength cut before onChange)", () => {
        render(<Controlled onComplete={() => {}} />);
        const input = screen.getByLabelText("Code");
        expect(input.maxLength === -1 || input.maxLength >= "123-456".length).toBe(true);
    });

    it("a key typed into a full field starts over", () => {
        const onComplete = vi.fn();
        render(<Controlled onComplete={onComplete} />);
        const input = screen.getByLabelText("Code");
        fireEvent.change(input, { target: { value: "123456" } });
        // Caret collapsed at the end (a tap on the field), then a 7: the browser gives "1234567".
        fireEvent.change(input, { target: { value: "1234567" } });
        expect(input.value).toBe("7");
        // Pasting a whole new code after the old one completes with the new code.
        fireEvent.change(input, { target: { value: "7654321" } });
        expect(input.value).toBe("654321");
        expect(onComplete).toHaveBeenLastCalledWith("654321");
    });

    it("does not complete while disabled", () => {
        const onComplete = vi.fn();
        render(<Controlled onComplete={onComplete} disabled />);
        fireEvent.change(screen.getByLabelText("Code"), { target: { value: "123456" } });
        expect(onComplete).not.toHaveBeenCalled();
    });

    it("labels the real input", () => {
        render(<Controlled onComplete={() => {}} />);
        const input = screen.getByLabelText("Code");
        expect(input.getAttribute("autocomplete")).toBe("one-time-code");
        expect(input.getAttribute("inputmode")).toBe("numeric");
    });
});

describe("CodeForm", () => {
    it("a rejected code stays visible until the next key", async () => {
        const onSubmit = vi.fn().mockRejectedValue(new Error("That code is not valid."));
        render(<CodeForm label="Code from the app" hint="6 digits." submitLabel="Continue" onSubmit={onSubmit} />);
        const input = screen.getByLabelText("Code from the app");
        await act(async () => { fireEvent.change(input, { target: { value: "123456" } }); });
        expect(onSubmit).toHaveBeenCalledTimes(1);
        expect(input.value).toBe("123456");
        expect(screen.getByText("That code is not valid.")).toBeTruthy();
        expect(input.getAttribute("aria-invalid")).toBe("true");
        // The rejected digits are selected, so the next key replaces them.
        expect([input.selectionStart, input.selectionEnd]).toEqual([0, 6]);
        fireEvent.change(input, { target: { value: "7" } });
        expect(input.value).toBe("7");
        expect(screen.queryByText("That code is not valid.")).toBeNull();
    });
});
