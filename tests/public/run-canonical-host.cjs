globalThis.AsyncLocalStorage ??= require("node:async_hooks").AsyncLocalStorage;
const assert = require('node:assert/strict');
const { unstable_getResponseFromNextConfig: simulate } = require('next/experimental/testing/server');
process.env.VERCEL_ENV = 'production';
process.env.NEXT_PUBLIC_SITE_URL = 'https://www.usefinalframe.xyz';
const nextConfig = require('../../next.config.js');
const origin = 'https://usefinalframe.com';
const request = (host, path) => simulate({ url: 'https://' + host + path, headers: { host }, nextConfig });

(async () => {
    assert.equal(nextConfig.env.NEXT_PUBLIC_SITE_URL, origin);
    for (const host of ['usefinalframe.xyz', 'www.usefinalframe.xyz', 'www.usefinalframe.com']) {
        for (const path of ['/', '/studio?film=late-order', '/login?redirect=%2Fdashboard%2Fcreate',
            '/reset-password?email=demo%2Bowner%40example.com', '/performances/films/rain.mp4', '/dashboard/create?intent=CREATE_VIDEO&mode=IDEA']) {
            const res = await request(host, path);
            assert.equal(res.status, 308, host + path);
            assert.equal(res.headers.get('location'), origin + path);
        }
    }
    for (const host of ['usefinalframe.com','localhost:3000','preview.vercel.app','usefinalframeXxyz','usefinalframe.xyz.example.com']) {
        const res = await request(host, '/dashboard/create');
        assert.equal(res.headers.get('location'), null, host);
    }
    console.log('PASS legacy hosts preserve paths and query parameters, primary and unrelated hosts stay untouched');
})().catch(error => { console.error(error); process.exitCode = 1; });
