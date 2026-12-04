"use client";

import { Component, createContext, useContext } from "react";
import dynamic from "next/dynamic";
import { viewBox } from "@/lib/flow/geometry.mjs";

// The only flow code in the lesson bundle: motion, the engine and flow.css load with flowDiagram.jsx.
const Fallback = createContext(null);
const Loading = () => useContext(Fallback);
const FlowDiagram = dynamic(() => import("./flowDiagram"), { ssr: false, loading: Loading });

class Boundary extends Component {
    state = { failed: false };
    static getDerivedStateFromError() {
        return { failed: true };
    }
    render() {
        return this.state.failed ? this.props.fallback : this.props.children;
    }
}

// Space held while the chunk loads when there is no poster: the picture's own aspect ratio.
function EmptyBox({ nodes }) {
    const { width, height } = viewBox(nodes);
    return <div className="w-full" style={Number.isFinite(width / height) ? { aspectRatio: `${width} / ${height}` } : undefined} />;
}

export default function FlowBlock({ value, fallback }) {
    const ok = (list) => Array.isArray(list) && list.length > 0;
    if (!ok(value?.nodes) || !ok(value?.steps)) return fallback;

    return (
        <Boundary fallback={fallback}>
            <Fallback.Provider value={fallback ?? <EmptyBox nodes={value.nodes} />}>
                <FlowDiagram value={value} />
            </Fallback.Provider>
        </Boundary>
    );
}
