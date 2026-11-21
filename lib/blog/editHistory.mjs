// Undo/redo reducer for the editor: pure, in-memory only (never sent to the server).
const MAX_PAST = 200;
const COALESCE_MS = 500;

const push = (state, entry, typing) => ({
    past: [...state.past, state.present].slice(-MAX_PAST),
    present: entry,
    future: [],
    ...(typing && { typing: true }),
});

export function historyReducer(state, action) {
    switch (action.type) {
        case "type": {
            const { entry } = action;
            const joins = state.typing && entry.at - state.present.at <= COALESCE_MS && !/\s$/.test(entry.body);
            return joins ? { past: state.past, present: entry, future: [], typing: true } : push(state, entry, true);
        }
        case "commit":
            return push(state, action.entry, false);
        case "undo": {
            if (!state.past.length) return state;
            return {
                past: state.past.slice(0, -1),
                present: state.past.at(-1),
                future: [state.present, ...state.future],
            };
        }
        case "redo": {
            if (!state.future.length) return state;
            return {
                past: [...state.past, state.present],
                present: state.future[0],
                future: state.future.slice(1),
            };
        }
        case "reset":
            return { past: [], present: action.entry, future: [] };
        default:
            return state;
    }
}

export const canUndo = (state) => state.past.length > 0;
export const canRedo = (state) => state.future.length > 0;
