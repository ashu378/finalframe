import { lookup } from 'node:dns/promises';
import { request } from 'node:https';
import { isIP } from 'node:net';
import ipaddr from 'ipaddr.js';

export function websiteUrl(input: string) {
    const url = new URL(input);
    if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.port ||
        isIP(url.hostname.replace(/^\[|\]$/g, ''))
    ) {
        throw new Error('Enter a public HTTPS website address.');
    }
    url.hash = '';
    return url;
}

export function publicAddress(address: string) {
    return ipaddr.process(address).range() === 'unicast';
}

export async function readWebsiteResource(
    start: URL,
    signal: AbortSignal,
    limit = 2_000_000,
) {
    let url = start;
    for (let redirect = 0; redirect <= 4; redirect++) {
        url = websiteUrl(url.href);
        signal.throwIfAborted();
        const addresses = await lookup(url.hostname, {
            all: true,
            verbatim: true,
        });
        if (
            !addresses.length ||
            !addresses.every((item) => publicAddress(item.address))
        )
            throw new Error('The website must be publicly accessible.');
        const address =
            addresses.find((item) => item.family === 4) ?? addresses[0];
        // Connect to the address we validated while retaining the original TLS host.
        const result = await new Promise<{
            status: number;
            location?: string;
            type: string;
            body: Buffer;
        }>((resolve, reject) => {
            const req = request(
                url,
                {
                    agent: false,
                    signal,
                    family: address.family,
                    lookup: (_host, _options, callback) =>
                        callback(null, address.address, address.family),
                    headers: {
                        'user-agent':
                            'Mozilla/5.0 (compatible; FinalFrame website capture)',
                        'accept-encoding': 'identity',
                    },
                },
                (res) => {
                    const status = res.statusCode ?? 500;
                    const type =
                        res.headers['content-type'] ??
                        'application/octet-stream';
                    if (status >= 300 && status < 400) {
                        resolve({
                            status,
                            type,
                            location: res.headers.location,
                            body: Buffer.alloc(0),
                        });
                        res.destroy();
                        return;
                    }
                    let count = 0;
                    const chunks: Buffer[] = [];
                    res.on('error', reject);
                    res.on('data', (chunk: Buffer) => {
                        count += chunk.length;
                        if (count > limit)
                            res.destroy(
                                new Error(
                                    'Website resource exceeds the capture limit.',
                                ),
                            );
                        else chunks.push(chunk);
                    });
                    res.on('end', () =>
                        resolve({ status, type, body: Buffer.concat(chunks) }),
                    );
                },
            );
            req.on('error', reject);
            req.end();
        });
        if (!result.location) return { ...result, url: url.href };
        url = new URL(result.location, url);
    }
    throw new Error('Too many website redirects.');
}
