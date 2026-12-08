import { createContext, useContext, useEffect, useState, useSyncExternalStore } from "react";

export type ScrollSentinelStore = {
    subscribe: (cb: () => void) => () => void;
    getSentinel: () => HTMLDivElement | null;
}

export const scrollContext = createContext<ScrollSentinelStore | null>(null);

export function useScrollYJudge(scrollThreshold: number): boolean {
    const ctx = useContext(scrollContext);

    if (!ctx) {
        throw new Error('useScrollYJudge must be used within <ScrollProvider />');
    }

    const sentinel = useSyncExternalStore(
        ctx.subscribe,
        ctx.getSentinel,
        () => null
    );

    const [isScrolled, setIsScrolled] = useState(false);

    useEffect(() => {
        if (sentinel === null) return;

        const { top } = sentinel.getBoundingClientRect();
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setIsScrolled(top < -scrollThreshold);

        const io = new IntersectionObserver(
            ([entry]) => {
                setIsScrolled(!entry.isIntersecting);
            },
            {
                root: null,
                rootMargin: `${scrollThreshold}px 0px 0px 0px`,
                threshold: 0,
            }
        );

        io.observe(sentinel);
        return () => io.disconnect();
    }, [sentinel, scrollThreshold]);

    return isScrolled;
}