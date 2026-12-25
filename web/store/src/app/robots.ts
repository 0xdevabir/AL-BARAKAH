import type { MetadataRoute } from 'next';
import { SITE } from '@/lib/server';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: { userAgent: '*', allow: '/', disallow: ['/account', '/cart', '/checkout', '/orders', '/login', '/doctors/bookings', '/r/', '/c/', '/admin', '/doctor/', '/rider', '/partner'] },
    sitemap: `${SITE}/sitemap.xml`,
  };
}
