'use client';

import { useEffect, useRef, useState } from "react";

import { adminClient } from "@/clients/premium.client";
import { registerStepUp } from "@/lib/adminStepUp";
import CodeForm from "@/components/admin/mfa/codeForm";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/shadcn/dialog";

/**
 * Asks for a code from the authenticator app when a sensitive admin action needs a recent
 * confirmation (403 REAUTH_REQUIRED); the request that triggered it is replayed on success.
 */
export default function StepUpDialog() {
    const [open, setOpen] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const resolver = useRef(null);

    useEffect(() => registerStepUp(() => new Promise((resolve) => {
        resolver.current?.(false);
        resolver.current = resolve;
        setAttempt((count) => count + 1);   // a fresh form each time
        setOpen(true);
    })), []);

    const finish = (result) => {
        resolver.current?.(result);
        resolver.current = null;
        setOpen(false);
    };

    return (
        <Dialog open={open} onOpenChange={(value) => { if (!value) finish(false); }}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Confirm with your authenticator app</DialogTitle>
                    <DialogDescription>This action needs a confirmation from the last 15 minutes. The action continues after the code is accepted.</DialogDescription>
                </DialogHeader>
                <CodeForm
                    key={attempt}
                    id="step-up-code"
                    label="Code from the app"
                    hint="6 digits from your authenticator app."
                    submitLabel="Confirm"
                    allowRecovery
                    onCancel={() => finish(false)}
                    onSubmit={async (code) => { await adminClient.verifyMfa(code); finish(true); }}
                />
            </DialogContent>
        </Dialog>
    );
}
