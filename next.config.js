// Keep builds deterministic when the execution environment cannot refresh
// Browserslist's caniuse-lite metadata. The dependency can be refreshed with
// `pnpm dlx update-browserslist-db@latest` when registry access is available.
process.env.BROWSERSLIST_IGNORE_OLD_DATA ??= 'true';

const primaryOrigin = 'https://usefinalframe.com';

/** @type {import('next').NextConfig} */
const nextConfig = {
    async headers() {
        return [
            {
                source: '/performance-worker.js',
                // Worker fetches are independent of the document policy. Permit only
                // this site's assets and the worker's local, reusable WASM buffer.
                headers: [{ key: 'Content-Security-Policy', value: "connect-src 'self' blob:" }],
            },
            {
                source: '/vision-1.5.0/:path*',
                headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }],
            },
        ];
    },
    // Both old hosts must redirect. Browsers may already have a permanent
    // redirect cached from the bare .xyz address to its www variant.
    async redirects() {
        return ['usefinalframe.xyz', 'www.usefinalframe.xyz', 'www.usefinalframe.com'].map(host => ({
            source: '/:path*',
            has: [{ type: 'host', value: host.replaceAll('.', '\\.') }],
            destination: primaryOrigin + '/:path*',
            permanent: true,
        }));
    },
    outputFileTracingIncludes: { '/api/website-capture': ['./scripts/website/*.py'], '/dashboard/recut': ['./scripts/footage/*.py', './.media-tools/*.gz', './public/fonts/manrope.ttf'], '/dashboard/presenter': ['./.media-tools/*.gz'], '/api/health/media': ['./.media-tools/*.gz'] },
    serverExternalPackages: ['playwright-core'],
    // Preserve loopback origins during local auth redirects. Next 16.1's
    // normalizer otherwise rewrites 127.0.0.1 to localhost during logout.
    skipProxyUrlNormalize: process.env.NODE_ENV === 'development',
    // The Convex URL is public configuration, not a secret. Keep a safe
    // production fallback so a Vercel deployment cannot crash during client
    // hydration when the dashboard environment variable is missing.
    env: {
        NEXT_PUBLIC_SITE_URL: process.env.VERCEL_ENV === 'production'
            ? primaryOrigin
            : process.env.NEXT_PUBLIC_SITE_URL || primaryOrigin,
        NEXT_PUBLIC_CONVEX_URL:
            process.env.NEXT_PUBLIC_CONVEX_URL ||
            'https://knowing-snail-785.convex.cloud',
    },
    experimental: {
        proxyClientMaxBodySize: '50mb',
        serverActions: {
            bodySizeLimit: '50mb',
        },
    },
};

module.exports = nextConfig;
