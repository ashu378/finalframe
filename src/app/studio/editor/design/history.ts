import type { Artwork } from './document';
type History = {
    current: Artwork;
    undo: Artwork[];
    redo: Artwork[];
    group?: string;
    last?: number;
};
type Edit =
    | { type: 'reset'; doc: Artwork }
    | { type: 'edit'; doc: Artwork; key?: string; time: number }
    | { type: 'undo' | 'redo' };
export const initial = (current: Artwork): History => ({ current, undo: [], redo: [] });
export function history(state: History, action: Edit): History {
    switch (action.type) {
        case 'reset':
            return initial(action.doc);
        case 'edit': {
            if (action.doc === state.current) return state;
            const grouped =
                action.key && action.key === state.group && action.time - (state.last ?? 0) < 850;
            return {
                undo: grouped ? state.undo : [...state.undo.slice(-59), state.current],
                current: action.doc,
                redo: [],
                group: action.key,
                last: action.time,
            };
        }
        case 'undo':
        case 'redo': {
            const from = action.type;
            const to = action.type === 'undo' ? 'redo' : 'undo';
            const current = state[from].at(-1);
            if (!current) return state;
            return {
                ...initial(current),
                [from]: state[from].slice(0, -1),
                [to]: [...state[to], state.current],
            };
        }
    }
}
