import { config } from "@/data/site-config";
import type { NextConfig } from "next";
import withStyleXBuilder from "@stylexswc/nextjs-plugin/turbopack";

const isProd = process.env.NODE_ENV === "production";

const nextConfig: NextConfig = {
    output: "export",
    assetPrefix: isProd ? config.optimize.cdn_prefix : undefined,
    reactCompiler: true,
    experimental: {
        optimizeCss: true,
        turbopackFileSystemCacheForDev: true,
    },
};

const withStylex = withStyleXBuilder({
    rsOptions: {
        dev: !isProd,
        aliases: {
            "@/*": ["./src/*"],
        },
    },
});

const configured = withStylex(nextConfig);
if (!isProd) {
    // Append after the StyleX rules, preserving their positions in the dev cache.
    const rules = configured.turbopack!.rules!;
    rules["*.md"] = {
        condition: { query: "?aki-index" },
        loaders: ["./src/libs/content/markdown-index-loader.mjs"],
        type: "ecmascript",
    };
    const ts = rules["*.ts"];
    rules["*.ts"] = [
        {
            condition: { query: "?aki-revision" },
            loaders: ["./src/libs/content/revision-loader.mjs"],
            type: "ecmascript",
        },
        ...(Array.isArray(ts) ? ts : [ts]),
    ];
}
export default configured;
