import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // Allow longer function execution time for MCP tool calls
  experimental: {
    serverActions: {},
  },
};

export default nextConfig;
