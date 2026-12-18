# Production 跨构建缓存

每轮重新发布元数据索引，按 Markdown 全文和编译指纹安全复用已验证的单篇正文；只改 Frontmatter 也重编译该篇。

- Design: `.artideck/artifacts/document/production-cache/doc.xml`
- Read: `adeck get --artifact document/production-cache --detail --project-dir <repo-root>`
- Approved: 2026-12-18
