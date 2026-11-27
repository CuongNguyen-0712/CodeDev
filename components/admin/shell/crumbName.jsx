'use client';

import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useState } from "react";

const CrumbNameContext = createContext(null);

/** Holds the name a detail page registers, for the breadcrumb's last segment. */
export function CrumbNameProvider({ children }) {
    // { pathname, name }: a name is shown only on the page that registered it, never for one render on the next page.
    const [entry, setEntry] = useState(null);
    const value = useMemo(() => [entry, setEntry], [entry]);
    return <CrumbNameContext.Provider value={value}>{children}</CrumbNameContext.Provider>;
}

/** The registered name, or null (the breadcrumb then shows the id). */
export function useRegisteredCrumbName() {
    const entry = useContext(CrumbNameContext)?.[0];
    const pathname = usePathname();
    return entry?.pathname === pathname ? entry.name : null;
}

/** A detail page calls this with its loaded name; it is cleared when the page unmounts. */
export function useCrumbName(name) {
    const setEntry = useContext(CrumbNameContext)?.[1];
    const pathname = usePathname();
    useEffect(() => {
        if (!setEntry || !name) return;
        setEntry({ pathname, name });
        return () => setEntry(null);
    }, [setEntry, name, pathname]);
}
