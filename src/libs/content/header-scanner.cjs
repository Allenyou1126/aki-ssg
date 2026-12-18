// Shared by the Node loader (before Next transpiles TypeScript) and the CMS.
const fence = /^---[ \t]*$/;

// Match remark-frontmatter's unindented fences. Do not trim YAML block scalars.
class HeaderScanner {
    text = "";
    lineStart = 0;
    yamlStart = -1;
    lineBreak = /\r\n|\r|\n/g;

    /** @param {string} chunk @param {boolean} eof @returns {string | undefined} */
    append(chunk, eof) {
        this.text += chunk;
        while (true) {
            const end = this.lineBreak.exec(this.text);
            if (!end && !eof) {
                this.lineBreak.lastIndex = this.text.length;
                return;
            }
            if (!eof && end?.[0] === "\r" && this.lineBreak.lastIndex === this.text.length) {
                this.lineBreak.lastIndex = end.index; // CRLF split across reads
                return;
            }
            const line = this.text.slice(this.lineStart, end?.index);
            if (this.yamlStart < 0) {
                if (!end || !fence.test(line.replace(/^\uFEFF/, ""))) {
                    throw new Error("Frontmatter not found.");
                }
                this.yamlStart = this.lineBreak.lastIndex;
            } else if (fence.test(line)) {
                const yaml = this.text.slice(this.yamlStart, this.lineStart).replace(/(?:\r\n|\r|\n)$/, "");
                if (!yaml) throw new Error("Frontmatter data is empty.");
                return yaml;
            }
            if (!end) throw new Error("Unclosed frontmatter.");
            this.lineStart = this.lineBreak.lastIndex;
        }
    }
}

/** @param {string} source */
function extractFrontmatter(source) {
    const header = new HeaderScanner().append(source, true);
    if (!header) throw new Error("Frontmatter not found.");
    return header;
}

module.exports = { HeaderScanner, extractFrontmatter };
