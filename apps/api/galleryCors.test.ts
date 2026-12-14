import { describe, expect, it } from 'vitest';
import worker from './index';
import type { AppBindings } from './types/hono';

const portfolioOrigins = ['https://sikkema.art', 'https://sikkema.ca'];
const env = {
    CORS_ORIGINS: 'https://rivvon.ca',
    VIDEO_GALLERY_CORS_ORIGINS: portfolioOrigins.join(','),
    DB: {
        prepare: () => ({
            bind: () => ({ all: async () => ({ results: [] }), first: async () => null }),
            first: async () => ({ total: 0 }),
        }),
    },
} as unknown as AppBindings;

function request(path: string, origin: string, preflightMethod?: string) {
    const headers = new Headers({ Origin: origin });
    if (preflightMethod) headers.set('Access-Control-Request-Method', preflightMethod);
    return worker.fetch(new Request(`https://api.rivvon.ca${path}`, {
        method: preflightMethod ? 'OPTIONS' : 'GET',
        headers,
    }), env);
}

describe('portfolio gallery CORS', () => {
    it.each(portfolioOrigins)('allows anonymous gallery reads from %s', async (origin) => {
        const gallery = await request('/videos?limit=24&offset=0', origin);
        expect(gallery.status).toBe(200);
        expect(gallery.headers.get('Access-Control-Allow-Origin')).toBe(origin);
        expect(gallery.headers.get('Access-Control-Allow-Credentials')).toBeNull();
        expect(gallery.headers.get('Vary')).toContain('Origin');

        const detail = await request('/videos/missing', origin);
        expect(detail.status).toBe(404);
        expect(detail.headers.get('Access-Control-Allow-Origin')).toBe(origin);

        const preflight = await request('/videos', origin, 'GET');
        expect(preflight.status).toBe(204);
        expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe(origin);
        expect(preflight.headers.get('Access-Control-Allow-Methods')).toBe('GET, HEAD');
    });

    it('limits portfolio access to gallery reads and keeps credentialed Rivvon access', async () => {
        const [origin] = portfolioOrigins;
        expect((await request('/my-videos', origin)).headers.get('Access-Control-Allow-Origin')).toBeNull();
        expect((await request('/videos', origin, 'POST')).headers.get('Access-Control-Allow-Origin')).not.toBe(origin);
        expect((await request('/videos', 'https://other.example')).headers.get('Access-Control-Allow-Origin')).toBeNull();
        expect((await request('/videos', 'https://rivvon.ca')).headers.get('Access-Control-Allow-Credentials')).toBe('true');
    });
});
