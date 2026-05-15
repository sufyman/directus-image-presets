import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts", "src/react.tsx"],
  format: ["esm"],
  dts: true,
  clean: true,
  external: ["react", "react/jsx-runtime"],
  target: "es2022",
});
