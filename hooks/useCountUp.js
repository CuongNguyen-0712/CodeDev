import { useEffect, useRef, useState } from "react";

// Equals --duration-count in app/globals.css.
const COUNT_MS = 600;

const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * The number to show for `value`: null until `value` is a finite number, that first number at
 * once, and every later one approached in integers over COUNT_MS from the number on screen.
 * Jumps when the learner asked for reduced motion (the CSS rule does not reach JS).
 */
export function useCountUp(value) {
    const target = Number.isFinite(value) ? value : null;
    const [shown, setShown] = useState(target);
    const shownRef = useRef(target);

    useEffect(() => {
        const from = shownRef.current;
        const show = (next) => {
            shownRef.current = next;
            setShown(next);
        };
        if (target === null || from === null || from === target || prefersReducedMotion()) {
            show(target);
            return undefined;
        }
        // Elapsed time, not a frame count: a frame that arrives late (background tab) lands on the target.
        const start = performance.now();
        let frame = requestAnimationFrame(function tick() {
            const progress = Math.min(1, (performance.now() - start) / COUNT_MS);
            show(progress === 1 ? target : Math.round(from + (target - from) * (1 - (1 - progress) ** 3)));
            if (progress < 1) frame = requestAnimationFrame(tick);
        });
        return () => cancelAnimationFrame(frame);
    }, [target]);

    // The first real value, and the loss of one, show in the same render; the effect then catches up.
    return target === null || shown === null ? target : shown;
}
