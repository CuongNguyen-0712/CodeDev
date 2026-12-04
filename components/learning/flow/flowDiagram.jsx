"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { animate, useInView, useMotionValue, useMotionValueEvent, useReducedMotion } from "motion/react";
import { LuChevronLeft, LuChevronRight, LuMaximize, LuMinimize, LuPause, LuPlay, LuRotateCcw } from "react-icons/lu";
import { project, viewBox } from "@/lib/flow/geometry.mjs";
import { beatsOf, withSend } from "@/lib/flow/cells.mjs";
import { engineFor } from "@/lib/flow/engine.mjs";
import { LANE_W, laneLayout } from "@/lib/flow/lanes.mjs";
import { placeTags } from "@/lib/flow/tags.mjs";
import { LINK_KINDS } from "@/lib/flow/validate.mjs";
import LaneScene from "./flowLanes";
import FlowScene, { RESOURCE_TAG } from "./flowScene";
import "@/styles/learning/flow.css";

// Animated isometric flow in a lesson. One motion value (ms) is the clock; the picture is sceneAt(timeline, clock).
const LIFT_S = 0.45;
// A jump (Previous, Next, a progress segment) fades for FADE ms (transient marks gone in OUT ms), holds still, then plays.
const OUT = 180, FADE = 250, HOLD = 250, JUMP = FADE + HOLD;
const DOT_KINDS = ["req", "res", "evt"];

export default function FlowDiagram({ value }) {
    const t = useTranslations("shell.portableText");
    const reduced = !!useReducedMotion();
    // Computed during render so a malformed block throws into FlowBlock's error boundary.
    const timeline = value.type === "timeline", engine = engineFor(value), { stepAt, restTime, sceneAt } = engine; // module constants, so `engine` is stable
    const tl = useMemo(() => engine.build(value), [engine, value]);
    const tags = useMemo(() => (timeline ? null : placeTags(value)), [value, timeline]);
    const lanes = useMemo(() => (timeline ? laneLayout(value) : null), [value, timeline]);
    const vb = useMemo(() => (lanes ? lanes.viewBox : viewBox(value.nodes, value.rows)), [value, lanes]);

    const clock = useMotionValue(reduced ? restTime(tl, 0) : 0);
    const liftValue = useMotionValue(0);
    const [time, setTime] = useState(() => clock.get());
    const [lift, setLift] = useState(0);
    useMotionValueEvent(clock, "change", setTime);
    useMotionValueEvent(liftValue, "change", setLift);
    // ms into the running jump; JUMP when none runs. `from` is the picture the jump fades away from.
    const jumpValue = useMotionValue(JUMP);
    const [jumpMs, setJumpMs] = useState(JUMP);
    const [from, setFrom] = useState(null);
    useMotionValueEvent(jumpValue, "change", setJumpMs);
    const jumpAnim = useRef(null);
    const cancelJump = () => {
        jumpAnim.current?.stop();
        jumpValue.set(JUMP);
        setFrom(null);
    };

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
    useEffect(() => () => { replayId.current++; liftAnim.current?.stop(); jumpAnim.current?.stop(); }, []);

    // Full screen inside the page (a fixed layer over the viewport), not the device's Fullscreen API.
    const [full, setFull] = useState(false);
    useEffect(() => {
        if (!full) return;
        const close = (e) => e.key === "Escape" && setFull(false);
        const overflow = document.body.style.overflow;
        document.addEventListener("keydown", close);
        document.body.style.overflow = "hidden";
        return () => {
            document.removeEventListener("keydown", close);
            document.body.style.overflow = overflow;
        };
    }, [full]);
    const toggleFull = () => setFull((f) => !f);

    useEffect(() => {
        const sync = () => setHidden(document.hidden);
        document.addEventListener("visibilitychange", sync);
        return () => document.removeEventListener("visibilitychange", sync);
    }, []);

    // Starts once, when half the figure is in view.
    useEffect(() => {
        if (started && !reduced) setWantPlay(true);
    }, [started, reduced]);

    const jumping = jumpMs < JUMP;
    const playing = wantPlay && inView && !hidden && !jumping;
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

    // A phone scrolls the picture (see .flow_svg): a scene opens on its middle, a timeline keeps its playhead in view.
    const scroller = useRef(null);
    useEffect(() => {
        const el = scroller.current;
        if (!timeline && el && el.scrollWidth > el.clientWidth) el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
    }, [timeline]);
    useEffect(() => {
        const el = scroller.current;
        if (!lanes || !el || el.scrollWidth <= el.clientWidth) return;
        const x = ((project([lanes.gx(scene.ms), -(LANE_W / 2 + 0.1)]).x - vb.x) / vb.width) * el.scrollWidth, w = el.clientWidth;
        if (x < el.scrollLeft + 0.2 * w || x > el.scrollLeft + 0.8 * w) el.scrollLeft = x - 0.4 * w;
    }, [lanes, vb, scene.ms]);

    const seek = (ms, play) => {
        // jump, not set: it stops a running clock animation first. With set, that animation's next frame
        // (or its stop() in the effect cleanup) writes the old time back over the seek.
        clock.jump(ms);
        setTime(ms);
        setWantPlay(play);
        setRun((n) => n + 1);
    };
    // The clock already holds the last requested step, so presses faster than renders still add up.
    const current = () => stepAt(tl, clock.get());
    const go = (i) => {
        i = Math.max(0, Math.min(last, i));
        if (!reduced && jumpValue.get() < JUMP && i === current()) return; // already on its way there: keep the running fade and hold
        const lifted = liftValue.get() !== 0; // marks are hidden while Replay lifts the scene
        cancelLift();
        if (reduced) {
            seek(restTime(tl, i), false);
        } else {
            // A press during the fade keeps fading from the first picture; during the hold, from the shown target, whose marks are already gone.
            const fading = jumpValue.get() < FADE;
            if (!fading) setFrom({ scene: sceneAt(tl, clock.get()), marks: jumpValue.get() >= JUMP && !lifted });
            jumpAnim.current?.stop();
            const at = fading ? jumpValue.get() : 0;
            jumpValue.set(at);
            jumpAnim.current = animate(jumpValue, JUMP, { duration: (JUMP - at) / 1000, ease: "linear", onComplete: () => setFrom(null) });
            seek(tl.steps[i].start, true);
        }
        setAnnounce(`${t("flowStep", { n: i + 1, total: tl.steps.length })}. ${value.steps[i].caption}`);
    };
    const replay = async () => {
        cancelLift();
        cancelJump();
        const id = replayId.current;
        setWantPlay(false);
        liftAnim.current = animate(liftValue, 1, { duration: LIFT_S, ease: "easeIn" });
        await liftAnim.current;
        if (replayId.current !== id) return;
        liftValue.set(0);
        seek(0, true);
    };
    // Pause lets a running jump finish its fade and hold, and the clock stays at the step; Play skips the rest of it.
    const togglePlay = () => {
        cancelLift();
        if (wantPlay) return setWantPlay(false);
        cancelJump();
        if (time >= tl.total) seek(0, true);
        else setWantPlay(true);
    };

    // Progress: one tab stop on the current segment; arrows, Home and End jump and take the focus along.
    const KEYS = { ArrowLeft: -1, ArrowRight: 1 };
    const onStepKey = (e) => {
        const cur = current(), i = e.key === "Home" ? 0 : e.key === "End" ? last : e.key in KEYS ? cur + KEYS[e.key] : null;
        if (i == null) return;
        e.preventDefault();
        const to = Math.max(0, Math.min(last, i));
        if (to !== cur) go(to);
        e.currentTarget.parentElement.children[to].focus();
    };
    const fade = jumping && from ? { from: from.scene, p: Math.min(1, jumpMs / FADE), k: from.marks ? Math.max(0, 1 - jumpMs / OUT) : 0 } : null;

    // Legend: only the kinds this flow uses, one group per kind of mark, a group only when it has items.
    const sent = value.steps.flatMap((s) => beatsOf(s).map(withSend)).map((b) => b.send).filter(Boolean);
    const sends = new Set(sent.map((x) => x.kind));
    const dotWords = { req: t("flowLegendReq"), res: t("flowLegendRes"), evt: t("flowLegendEvt") };
    const linkWords = { http: t("flowLegendHttp"), sql: t("flowLegendSql"), event: t("flowLegendEvent"), job: t("flowLegendJob") };
    const resourceWords = { table: t("flowLegendTable"), topic: t("flowLegendTopic") };
    // Tones a cells flow uses: its rows, and any a move or mark recolours an item with.
    const toneWords = { ...linkWords, muted: t("flowLegendMuted") };
    const tones = [...new Set([...(value.rows ?? []).map((r) => r.tone), ...value.steps.flatMap((s) => beatsOf(s).flatMap((b) => [b.move?.tone, b.mark?.tone]))].filter((x) => x && x !== "err"))];
    const chip = (tone, label) => [`${tone}:${label}`, `flow_tag flow_tag_sq flow_tag_${tone}`, label];
    const legend = timeline ? [
        [t("flowLegendLanes"), value.lanes.map((l) => chip(l.tone, l.label))],
        [t("flowLegendSpans"), [...(value.spans ?? []).map((x) => [x.lane, x.label]), ...(value.timers ?? []).map((x) => [x.lane, x.label])]
            .filter(([, label]) => label).map(([lane, label]) => chip(value.lanes.find((l) => l.id === lane).tone, label))
            .filter(([key], i, all) => all.findIndex(([k]) => k === key) === i)],
    ].filter(([, items]) => items.length > 0) : [
        [t("flowLegendCells"), tones.map((tone) => chip(tone, toneWords[tone]))],
        [t("flowLegendDots"), [
            ...DOT_KINDS.filter((k) => sends.has(k)).map((k) => [k, `flow_legend_item flow_dot_${k}`, dotWords[k]]),
            ...(sent.some((x) => x.lost) ? [["lost", "flow_legend_item flow_dot_lost", t("flowLegendLost")]] : []),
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
        <figure className={full ? "flow_figure flow_full" : "flow_figure"} ref={ref}>
            <div className="flow_frame">
                <div className="flow_bar">
                    <span className="flow_title">{value.title}</span>
                    <div className="flow_controls">
                        {!reduced && (wantPlay ? button(t("flowPause"), togglePlay, LuPause) : button(t("flowPlay"), togglePlay, LuPlay))}
                        {!reduced && button(t("flowReplay"), replay, LuRotateCcw)}
                        {button(t("flowPrev"), () => go(current() - 1), LuChevronLeft, step === 0)}
                        {button(t("flowNext"), () => go(current() + 1), LuChevronRight, step === last)}
                        {full ? button(t("flowExitFullscreen"), toggleFull, LuMinimize) : button(t("flowFullscreen"), toggleFull, LuMaximize)}
                    </div>
                </div>
                <div className="flow_scroller" ref={scroller} tabIndex={0} role="group" aria-label={value.title}>
                    {/* Never narrower than 0.8 scale: a phone scrolls instead of shrinking the text. */}
                    <svg className="flow_svg" role="img" aria-label={value.alt} viewBox={`${vb.x} ${vb.y} ${vb.width} ${vb.height}`} style={{ "--flow-min-width": `${Math.round(vb.width * 0.8)}px` }}>
                        {timeline ? <LaneScene flow={value} scene={scene} lift={lift} fade={fade} reduced={reduced} /> : <FlowScene flow={value} scene={scene} tags={tags} lift={lift} fade={fade} />}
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
                <div className="flow_steps" role="group" aria-label={t("flowProgress")}>
                    {tl.steps.map((_, i) => (
                        <button key={i} type="button" className={i <= step ? "flow_step_on" : undefined} aria-label={t("flowGoTo", { n: i + 1 })}
                            aria-current={i === step ? "step" : undefined} tabIndex={i === step ? 0 : -1} onClick={() => go(i)} onKeyDown={onStepKey} />
                    ))}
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
