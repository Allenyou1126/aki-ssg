import AntiReverseProxy from "./AntiReverseProxy";
import { DarkModeClient } from "./DarkModeClient";
import { ScrollProvider } from "./ScrollProvider";

export default function LogicProvider({
    children,
}: {
    readonly children?: React.ReactNode;
}) {
    return (
        <ScrollProvider>
            {children}
            <AntiReverseProxy />
            <DarkModeClient />
        </ScrollProvider>
    );
}
