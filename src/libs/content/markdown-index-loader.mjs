import { createHash } from "node:crypto";
import { extractFrontmatter } from "./header-scanner.cjs";

// Ask the bundler for bytes: text loaders can remove a UTF-8 BOM, which
// would put our revision out of sync with fs.readFile(..., 'utf8').
export const raw = true;
export default function markdownIndexLoader(input) {
    const text = input.toString("utf8");
    try {
        const frontmatter = extractFrontmatter(text);
        const digest = createHash("sha256").update(text).digest("hex");
        return `export default ${JSON.stringify({ frontmatter, digest })};`;
    } catch (error) {
        throw new Error(`${this.resourcePath}: ${error.message}`, { cause: error });
    }
}
