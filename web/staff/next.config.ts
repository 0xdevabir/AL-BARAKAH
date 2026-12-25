import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  devIndicators: false,
  output: 'standalone',
  // The staff portals share one domain with the store at /admin, /doctor, /delivery…; its own assets live under
  // /_staff/_next so they never collide with the store's /_next. Next strips the prefix when serving them.
  assetPrefix: '/_staff',
  transpilePackages: ['@albarakah/ui', '@albarakah/domain'],
};

export default nextConfig;
