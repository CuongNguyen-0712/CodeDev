// Picks the pure engine for a flow: round 1's scene flows, or timeline lanes.
import { buildLanes, lanesAt, lanesRestTime, stepAt as lanesStepAt } from "./lanes.mjs";
import { buildTimeline, restTime, sceneAt, stepAt } from "./timeline.mjs";

const scenes = { build: buildTimeline, stepAt, restTime, sceneAt };
const lanes = { build: buildLanes, stepAt: lanesStepAt, restTime: lanesRestTime, sceneAt: lanesAt };

export const engineFor = (flow) => (flow.type === "timeline" ? lanes : scenes);
