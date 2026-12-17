import { open } from "node:fs/promises";
import { StringDecoder } from "node:string_decoder";

const fence = /^---[ \t]*$/;

// Match remark-frontmatter's unindented fences. Do not trim YAML block scalars.
class HeaderScanner {
    private text = "";
    private lineStart = 0;
    private yamlStart = -1;
    private lineBreak = /\r\n|\r|\n/g;

    append(chunk: string, eof: boolean): string | undefined {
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

export function extractFrontmatter(source: string): string {
    return new HeaderScanner().append(source, true)!;
}

export async function readFrontmatter(path: string): Promise<string> {
    const scanner = new HeaderScanner();
    const decoder = new StringDecoder("utf8");
    const buffer = Buffer.allocUnsafe(4096);
    const file = await open(path, "r");
    try {
        while (true) {
            const { bytesRead } = await file.read(buffer);
            const chunk = bytesRead ? decoder.write(buffer.subarray(0, bytesRead)) : decoder.end();
            const yaml = scanner.append(chunk, bytesRead === 0);
            if (yaml !== undefined) return yaml;
        }
    } finally {
        await file.close();
    }
}
