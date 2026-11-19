'use client'

import { useTransition } from "react";
import { useRouter } from "@/i18n/navigation";
import { useTranslations } from "next-intl";

import { useCourseRegister } from "@/mutations/course.mutation";
import { useApp } from "@/contexts/appContext";

import { Button } from "@/components/shadcn/button";

import { LuLoaderCircle, LuPlay } from "react-icons/lu";

import { useCommerceFormat } from "./useCommerceFormat";

/**
 * Enrols (idempotent on the server: re-enrolling an owned course is fine) and opens the course.
 * Access is decided by the server: a 403 here means the purchase has not landed yet.
 */
export function StartLearningButton({ courseId, label, icon: Icon = LuPlay, onStarted, ...props }) {
    const router = useRouter();
    const t = useTranslations("commerce.startLearning");
    const { errorMessage } = useCommerceFormat();
    const { showAlert } = useApp();
    const register = useCourseRegister();
    const [isNavigating, startTransition] = useTransition();

    const busy = register.isPending || isNavigating;

    const handleClick = async () => {
        if (!courseId || busy) return;
        try {
            await register.mutateAsync(courseId);
            onStarted?.();
            startTransition(() => router.push(`/learning/${courseId}`));
        } catch (error) {
            showAlert(error?.status || 500, errorMessage(error, t("failed")));
        }
    };

    return (
        <Button type="button" onClick={handleClick} disabled={busy} aria-busy={busy} {...props}>
            {busy ? <LuLoaderCircle className="animate-spin" aria-hidden="true" /> : <Icon aria-hidden="true" />}
            {register.isPending ? t("opening") : label ?? t("label")}
        </Button>
    );
}

export default StartLearningButton;
