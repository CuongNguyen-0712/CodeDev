import { useEffect, useState } from "react";

/** False on mount and whenever `key` changes, true once `ms` has passed: lets first-load motion run once per view. */
export default function useSettled(key, ms = 500) {
    // Remembering which key has settled makes a new key read false at once, with no reset inside the effect.
    const [settledKey, setSettledKey] = useState(null);
    useEffect(() => {
        const t = setTimeout(() => setSettledKey(key), ms);
        return () => clearTimeout(t);
    }, [key, ms]);
    return settledKey === key;
}
