import { open } from "node:fs/promises";
import { StringDecoder } from "node:string_decoder";
import { HeaderScanner } from "./header-scanner.cjs";

export { extractFrontmatter } from "./header-scanner.cjs";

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
