// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

import { SummaryRows } from "@/components/admin/settings/settingsPage";

afterEach(cleanup);

describe("SummaryRows", () => {
    it("splits a storage summary into provider, endpoint and bucket badges", () => {
        render(<SummaryRows summary="minio 127.0.0.1:9000 buckets=public,private" label="Storage" />);
        expect(screen.getByText("Provider").nextElementSibling.textContent).toBe("minio");
        expect(screen.getByText("Endpoint").nextElementSibling.textContent).toBe("127.0.0.1:9000");
        expect(screen.getByText("Buckets").nextElementSibling.textContent).toBe("publicprivate");
        expect(screen.getByText("public")).toBeTruthy();
    });

    it("keeps a free-form summary as one row", () => {
        render(<SummaryRows summary="agentmail, then gmail fallback" label="Mail" />);
        expect(screen.getByText("Mail").nextElementSibling.textContent).toBe("agentmail, then gmail fallback");
    });

    it("says so when nothing is configured", () => {
        render(<SummaryRows summary="" label="Mail" />);
        expect(screen.getByText("Not configured")).toBeTruthy();
    });
});
