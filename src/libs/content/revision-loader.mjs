import { createHash } from "node:crypto";

// Establish explicit HMR dependencies without executing the compiler on list pages.
export default function revisionLoader(text) {
    return `export default "${createHash("sha256").update(text).digest("hex")}";`;
}
