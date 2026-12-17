import { registerHooks } from 'node:module';

// Test the TypeScript modules directly with Node 24, without booting Next.
registerHooks({
    resolve(name, context, next) {
        if (name.startsWith('@/')) name = new URL('../src/' + name.slice(2), import.meta.url).href;
        if ((name.startsWith('.') || name.startsWith('file:')) && !/\.\w+$/.test(name)) name += '.ts';
        const resolved = next(name, context);
        if (resolved.url.endsWith('.ts')) resolved.format = 'module-typescript';
        return resolved;
    },
});
