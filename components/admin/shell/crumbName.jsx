'use client';

import { createContext, useContext, useEffect, useState } from "react";

const CrumbNameContext = createContext(null);

/** Holds the name a detail page registers, for the breadcrumb's last segment. */
export function CrumbNameProvider({ children }) {
    const state = useState(null);
    return <CrumbNameContext.Provider value={state}>{children}</CrumbNameContext.Provider>;
}

/** The registered name, or null (the breadcrumb then shows the id). */
export const useRegisteredCrumbName = () => useContext(CrumbNameContext)?.[0] ?? null;

/** A detail page calls this with its loaded name; it is cleared when the page unmounts. */
export function useCrumbName(name) {
    const setName = useContext(CrumbNameContext)?.[1];
    useEffect(() => {
        if (!setName || !name) return;
        setName(name);
        return () => setName(null);
    }, [setName, name]);
}
