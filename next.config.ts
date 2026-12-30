import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["7fc84c83-25ef-4d96-abdf-b1947a318112--3001.westus3.adcproxy.io"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
