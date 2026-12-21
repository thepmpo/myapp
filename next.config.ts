import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Put article metadata in <head> for crawlers that only read the initial HTML.
  htmlLimitedBots: /.*/,
};

export default nextConfig;
