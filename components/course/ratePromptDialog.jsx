'use client';

import { useState } from "react";
import { useTranslations } from "next-intl";

import { useCourseRate } from "@/mutations/course.mutation";
import { useApp } from "@/contexts/appContext";
import { selectRatePromptOpen, useRewardsStore } from "@/stores/rewardsStore";
import { RatingStars } from "@/components/course/ratingStars";

import { Button } from "@/components/shadcn/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/shadcn/dialog";

// Copy per milestone (docs/superpowers/specs/2026-11-10-course-rating-section-design.md) lives in
// `course.ratePrompt.m<milestone>`; these are the milestones that have one.
const MILESTONES = [20, 50, 100];

/** Asks for a course rating after a lesson completion whose `ratePrompt` opened a milestone. */
export function askForRating({ courseId, prompt }) {
    if (!courseId || !MILESTONES.includes(prompt?.milestone)) return;
    useRewardsStore.getState().askForRating({ courseId, milestone: prompt.milestone });
}

/**
 * Mounted once in the root providers, like the level-up dialog, so it survives the lesson view
 * reloading after a completion. Opens only once the level-up dialog of the same completion is closed
 * (selectRatePromptOpen in stores/rewardsStore.js).
 */
export function RatePromptDialog() {
    const request = useRewardsStore((s) => s.ratePrompt);
    const open = useRewardsStore(selectRatePromptOpen);
    const close = useRewardsStore((s) => s.closeRatePrompt);
    // The last request stays rendered while the dialog fades out after close() cleared it.
    const [shown, setShown] = useState(request);
    if (request && request !== shown) setShown(request);

    return (
        <Dialog open={open} onOpenChange={(next) => !next && close()}>
            <DialogContent className="sm:max-w-sm text-center">
                {/* Keyed per request, so each milestone starts from no stars. */}
                {shown && <RatePromptForm key={`${shown.courseId}:${shown.milestone}`} request={shown} onDone={close} />}
            </DialogContent>
        </Dialog>
    );
}

function RatePromptForm({ request, onDone }) {
    const t = useTranslations("course.ratePrompt");
    const tRatings = useTranslations("course.ratings");
    const [stars, setStars] = useState(0);
    const { showAlert: alert } = useApp();
    const rate = useCourseRate();

    const save = async () => {
        try {
            await rate.mutateAsync({ courseId: request.courseId, stars });
            alert(200, t("thanks"));
            onDone();
        } catch (error) {
            alert(error?.status || 500, error?.message || tRatings("saveError"));
            // Already voted (the course page, another tab) or nothing open: retrying can never succeed.
            if (error?.code === "RATING_CLOSED" || error?.code === "RATING_NOT_ALLOWED") onDone();
        }
    };

    return (
        <>
            <DialogHeader className="items-center">
                <DialogTitle className="text-xl">{t(`m${request.milestone}.title`)}</DialogTitle>
                <DialogDescription>{t(`m${request.milestone}.description`)}</DialogDescription>
            </DialogHeader>
            <div className="flex justify-center py-1">
                <RatingStars value={stars} onChange={setStars} label={t("rate")} size="lg" disabled={rate.isPending} />
            </div>
            <DialogFooter className="sm:justify-center">
                <Button variant="outline" onClick={onDone} disabled={rate.isPending}>{t("notNow")}</Button>
                <Button onClick={save} disabled={!stars || rate.isPending}>{rate.isPending ? t("saving") : t("save")}</Button>
            </DialogFooter>
        </>
    );
}
