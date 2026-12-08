"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as stylex from "@stylexjs/stylex";
import { scrollContext } from "@/utils/useScrollYJudge";

const style = stylex.create({
    sentinel: {
        position: "absolute",
        top: 0,
        left: 0,
        width: "1px",
        height: "1px",
        pointerEvents: "none",
    },
});

export function ScrollProvider({
    children,
}: {
    readonly children?: React.ReactNode;
}) {
    const sentinelRef = useRef<HTMLDivElement>(null);
    const listenersRef = useRef(new Set<() => void>());
    const [mounted, setMounted] = useState(false);

    useEffect(() => {
        if (!mounted) {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            setMounted(true);
        }
    }, [mounted]);

    const subscribe = useCallback((cb: () => void) => {
        listenersRef.current.add(cb);
        return () => {
            listenersRef.current.delete(cb);
        };
    }, []);

    const getSentinel = useCallback(() => sentinelRef.current, []);

    const setRef = useCallback((node: HTMLDivElement | null) => {
        sentinelRef.current = node;
        listenersRef.current.forEach((cb) => cb());
    }, []);

    const value = useMemo(
        () => ({ subscribe, getSentinel }),
        [subscribe, getSentinel],
    );

    return (
        <scrollContext.Provider value={value}>
            {mounted &&
                createPortal(
                    <div
                        {...stylex.props(style.sentinel)}
                        ref={setRef}
                        aria-hidden
                    />,
                    document.body,
                )}
            {children}
        </scrollContext.Provider>
    );
}
