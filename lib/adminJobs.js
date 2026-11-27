import { functions } from "@/jobs";

/** Inngest functions for the System page. No last-run store exists, so only id and trigger. */
export function jobList() {
    return functions.map((f) => {
        const trigger = f.opts.triggers?.[0] || {};
        return trigger.cron ? { id: f.opts.id, kind: "cron", trigger: trigger.cron } : { id: f.opts.id, kind: "event", trigger: trigger.event ?? "" };
    });
}
