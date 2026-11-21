// Undo/redo reducer for the editor: pure, in-memory only (never sent to the server).
const MAX_PAST = 199; // plus `present` = 200 entries
const COALESCE_MS = 500;

const push = (state, entry, typing) => ({
    past: [...state.past, state.present].slice(-MAX_PAST),
    present: entry,
    future: [],
    ...(typing && { typing }),
});

export function historyReducer(state, action) {
    switch (action.type) {
        case "type": {
            const { entry } = action;
            // Coalesce per field, judged by the character just typed (not the end of the whole text).
            const field = entry.title !== state.present.title ? "title" : "body";
            const typed = entry[field][entry.selStart - 1];
            const joins =
                state.typing === field && entry.at - state.present.at <= COALESCE_MS && !(typed && /\s/.test(typed));
            return joins ? { past: state.past, present: entry, future: [], typing: field } : push(state, entry, field);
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
