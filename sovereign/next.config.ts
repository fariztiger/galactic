import path from "node:path";
import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const root = path.dirname(fileURLToPath(import.meta.url));

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // This folder has its own lockfile inside a monorepo-ish repo; pin tracing
  // to this directory so Next does not infer the repository root.
  outputFileTracingRoot: root,
};

export default nextConfig;
