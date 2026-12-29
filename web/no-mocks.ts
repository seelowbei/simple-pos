import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";

const worker = "mockServiceWorker.js";
const isMock = (id: string) => /\/src\/mocks\/|\/node_modules\/(@mswjs|msw)\/|virtual:msw/.test(id);

/** Stops the build if the mock server would be part of it. */
export function noMocks(): Plugin {
  let publicWorker = "";
  return {
    name: "no-mocks",
    apply: "build",
    enforce: "post",
    configResolved(config) {
      publicWorker = join(config.publicDir, worker);
    },
    generateBundle(_options, bundle) {
      const found = Object.values(bundle).flatMap((file) =>
        file.type === "chunk" ? file.moduleIds.filter(isMock) : [],
      );
      if (existsSync(publicWorker)) found.push(publicWorker);
      if (found.length > 0) {
        this.error(`The build includes the mock server:\n${found.slice(0, 5).join("\n")}`);
      }
    },
  };
}
