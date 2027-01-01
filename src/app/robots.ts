import type { MetadataRoute } from 'next';

// Internal admin tool: keep it out of search engines.
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', disallow: '/' } };
}
