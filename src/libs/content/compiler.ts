import { createCompiler } from "../markdown-compiler";
import { mathClassName } from "../rehype-extension/rehype-mathjax-plus";

// Loaded only on cache misses, after Next has transformed the StyleX declarations.
export const compiler = createCompiler(mathClassName);
