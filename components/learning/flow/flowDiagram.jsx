"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { animate, useInView, useMotionValue, useMotionValueEvent, useReducedMotion } from "motion/react";
import { LuChevronLeft, LuChevronRight, LuPause, LuPlay, LuRotateCcw } from "react-icons/lu";
import { viewBox } from "@/lib/flow/geometry.mjs";
import { placeTags } from "@/lib/flow/tags.mjs";
import { buildTimeline, restTime, sceneAt } from "@/lib/flow/timeline.mjs";
import { LINK_KINDS } from "@/lib/flow/validate.mjs";
import FlowScene, { RESOURCE_TAG } from "./flowScene";
import "@/styles/learning/flow.css";

// Animated isometric flow in a lesson. One motion value (ms) is the clock; the picture is sceneAt(timeline, clock).
const LIFT_S = 0.45;
const DOT_KINDS = ["req", "res", "evt"];

export default function FlowDiagram({ value }) {
    const t = useTranslations("shell.portableText");
    const reduced = !!useReducedMotion();
    // Computed during render so a malformed block throws into FlowBlock's error boundary.
    const tl = useMemo(() => buildTimeline(value), [value]);
    const tags = useMemo(() => placeTags(value), [value]);
    const vb = useMemo(() => viewBox(value.nodes), [value]);

    const clock = useMotionValue(reduced ? restTime(tl, 0) : 0);
    const liftValue = useMotionValue(0);
    const [time, setTime] = useState(() => clock.get());
    const [lift, setLift] = useState(0);
    useMotionValueEvent(clock, "change", setTime);
    useMotionValueEvent(liftValue, "change", setLift);

    const ref = useRef(null);
    const started = useInView(ref, { amount: 0.5, once: true });
    const inView = useInView(ref);
    const [hidden, setHidden] = useState(() => document.hidden);
    const [wantPlay, setWantPlay] = useState(false);
    const [run, setRun] = useState(0); // bumped on every seek so a playing clock restarts from the new time
    const [announce, setAnnounce] = useState("");
    // Replay lifts the scene away, then restarts. A step or Play chosen meanwhile cancels the restart.
    const replayId = useRef(0), liftAnim = useRef(null);
    const cancelLift = () => {
        replayId.current++;
        liftAnim.current?.stop();
        liftValue.set(0);
    };
    useEffect(() => () => { replayId.current++; liftAnim.current?.stop(); }, []);

    useEffect(() => {
        const sync = () => setHidden(document.hidden);
        document.addEventListener("visibilitychange", sync);
        return () => document.removeEventListener("visibilitychange", sync);
    }, []);

    // Starts once, when half the figure is in view.
    useEffect(() => {
        if (started && !reduced) setWantPlay(true);
    }, [started, reduced]);

    const playing = wantPlay && inView && !hidden;
    useEffect(() => {
        if (!playing) return;
        const left = tl.total - clock.get();
        if (left <= 0) {
            setWantPlay(false);
            return;
        }
        const controls = animate(clock, tl.total, { duration: left / 1000, ease: "linear", onComplete: () => setWantPlay(false) });
        return () => controls.stop();
    }, [playing, run, tl, clock]);

    const scene = sceneAt(tl, time), step = scene.step, last = tl.steps.length - 1;

    const seek = (ms, play) => {
        clock.set(ms);
        setTime(ms);
        setWantPlay(play);
        setRun((n) => n + 1);
    };
    const go = (i) => {
        cancelLift();
        seek(reduced ? restTime(tl, i) : tl.steps[i].start, !reduced);
        setAnnounce(`${t("flowStep", { n: i + 1, total: tl.steps.length })}. ${value.steps[i].caption}`);
    };
    const replay = async () => {
        cancelLift();
        const id = replayId.current;
        setWantPlay(false);
        liftAnim.current = animate(liftValue, 1, { duration: LIFT_S, ease: "easeIn" });
        await liftAnim.current;
        if (replayId.current !== id) return;
        liftValue.set(0);
        seek(0, true);
    };
    const togglePlay = () => {
        cancelLift();
        if (wantPlay) setWantPlay(false);
        else if (time >= tl.total) seek(0, true);
        else setWantPlay(true);
    };

    // Legend: only the kinds this flow uses, one group per kind of mark, a group only when it has items.
    const sends = new Set(value.steps.map((s) => s.send?.kind).filter(Boolean));
    const dotWords = { req: t("flowLegendReq"), res: t("flowLegendRes"), evt: t("flowLegendEvt") };
    const linkWords = { http: t("flowLegendHttp"), sql: t("flowLegendSql"), event: t("flowLegendEvent"), job: t("flowLegendJob") };
    const resourceWords = { table: t("flowLegendTable"), topic: t("flowLegendTopic") };
    const legend = [
        [t("flowLegendDots"), [
            ...DOT_KINDS.filter((k) => sends.has(k)).map((k) => [k, `flow_legend_item flow_dot_${k}`, dotWords[k]]),
            ...(value.steps.some((s) => s.send?.lost) ? [["lost", "flow_legend_item flow_dot_lost", t("flowLegendLost")]] : []),
        ]],
        [t("flowLegendLinks"), LINK_KINDS.filter((k) => value.links.some((l) => l.kind === k)).map((k) => [k, `flow_tag flow_tag_${k}`, linkWords[k]])],
        [t("flowLegendResources"), Object.entries(RESOURCE_TAG).filter(([k]) => value.nodes.some((n) => n.resource?.kind === k))
            .map(([k, tag]) => [k, `flow_tag flow_tag_sq flow_tag_${tag}`, resourceWords[k]])],
    ].filter(([, items]) => items.length > 0);
    // aria-disabled, not disabled: a disabled button drops keyboard focus at the first or last step.
    const button = (label, onClick, Icon, disabled = false) => (
        <button type="button" className="flow_button" aria-label={label} title={label} onClick={disabled ? undefined : onClick} aria-disabled={disabled || undefined}>
            <Icon fontSize={14} aria-hidden="true" />
        </button>
    );

    return (
        <figure className="flow_figure" ref={ref}>
            <div className="flow_frame">
                <div className="flow_bar">
                    <span className="flow_title">{value.title}</span>
                    <div className="flow_controls">
                        {!reduced && (wantPlay ? button(t("flowPause"), togglePlay, LuPause) : button(t("flowPlay"), togglePlay, LuPlay))}
                        {!reduced && button(t("flowReplay"), replay, LuRotateCcw)}
                        {button(t("flowPrev"), () => go(step - 1), LuChevronLeft, step === 0)}
                        {button(t("flowNext"), () => go(step + 1), LuChevronRight, step === last)}
                    </div>
                </div>
                <div className="flow_scroller" tabIndex={0} role="group" aria-label={value.title}>
                    {/* Never narrower than 0.8 scale: a phone scrolls instead of shrinking the text. */}
                    <svg className="flow_svg" role="img" aria-label={value.alt} viewBox={`${vb.x} ${vb.y} ${vb.width} ${vb.height}`} style={{ minWidth: Math.round(vb.width * 0.8) }}>
                        <FlowScene flow={value} scene={scene} tags={tags} lift={lift} />
                    </svg>
                </div>
                <div className="flow_caption">
                    <span className="flow_badge" aria-hidden="true">{step + 1}</span>
                    <span className="sr-only">{t("flowStep", { n: step + 1, total: tl.steps.length })}</span>
                    <ol className="flow_caption_list" aria-label={t("flowSteps")}>
                        {value.steps.map((s, i) => (
                            <li key={i} aria-current={i === step ? "step" : undefined} className={i === step ? undefined : "sr-only"}>{s.caption}</li>
                        ))}
                    </ol>
                    {/* Announced only when the learner changes step by hand, never during autoplay. */}
                    <span className="sr-only" aria-live="polite">{announce}</span>
                </div>
                <div className="flow_steps" aria-hidden="true">
                    {tl.steps.map((_, i) => <span key={i} className={i <= step ? "flow_step_on" : undefined} />)}
                </div>
                {legend.length > 0 && (
                    <div className="flow_legend" aria-hidden="true">
                        {legend.map(([head, items]) => (
                            <span key={head} className="flow_legend_group">
                                <b className="flow_legend_head">{head}</b>
                                {items.map(([key, className, label]) => <span key={key} className={className}>{label}</span>)}
                            </span>
                        ))}
                    </div>
                )}
            </div>
            {value.caption && <figcaption className="lesson_image_caption">{value.caption}</figcaption>}
        </figure>
    );
}
