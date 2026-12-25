import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  devIndicators: false,
  output: 'standalone',
  // The partner desk shares one domain with the store, under /partner (sign-in at /partner/<centre>).
  basePath: '/partner',
  transpilePackages: ['@albarakah/ui', '@albarakah/domain'],
};

export default nextConfig;
