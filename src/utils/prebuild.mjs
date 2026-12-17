import fs from "node:fs";
import path from "node:path";

const files_to_remove = [
	".friend-link.cms.json",
	".post-data.cms.json",
	".page-data.cms.json",
	".master.cms.lock",
	".loading.cms.lock",
];

// Only share artifacts within a single Next build until compiler fingerprinting exists.
await fs.promises.rm(path.join(process.cwd(), ".cms-cache"), { recursive: true, force: true });
await Promise.all(files_to_remove.map(file => fs.promises.rm(file, { force: true })));
