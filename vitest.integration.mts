import { defineConfig } from "vitest/config";

/** Tests against the Firestore and Auth emulators: `pnpm test:int`. */
export default defineConfig({
  test: {
    environment: "node",
    include: ["**/*.int.test.ts"],
    exclude: ["node_modules", ".next", ".claude"],
    // One emulator database for all files: run them one at a time.
    fileParallelism: false,
  },
});
