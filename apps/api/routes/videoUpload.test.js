import { describe, expect, it, vi } from 'vitest';
import { createSessionToken } from '../utils/session';
import { videoUploadRoutes } from './videoUpload';

async function createPublication(fileSize) {
    const admin = { id: 'admin', googleId: 'google-admin', email: 'admin@example.com', name: 'Admin' };
    const bind = vi.fn(() => ({ run: vi.fn() }));
    const prepare = vi.fn(() => ({ bind }));
    const env = {
        DB: { prepare },
        SESSION_SECRET: 'video-upload-test-secret',
        ADMIN_USERS: admin.email,
        R2_ACCOUNT_ID: 'test-account',
        R2_ACCESS_KEY_ID: 'test-access-key',
        R2_SECRET_ACCESS_KEY: 'test-secret-key',
    };
    const response = await videoUploadRoutes.request('/', {
        method: 'POST',
        headers: {
            Cookie: `session=${await createSessionToken(admin, env.SESSION_SECRET)}`,
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({ name: 'Test video', mimeType: 'video/mp4', width: 1920, height: 1080, duration: 60, fileSize }),
    }, env);
    return { response, prepare, bind };
}

describe('gallery video publication size', () => {
    it('prepares a direct R2 upload for a 3 GiB video', async () => {
        const { response, bind } = await createPublication(3_221_225_472);

        expect(response.status).toBe(201);
        expect((await response.json()).uploadUrl).toContain('test-account.r2.cloudflarestorage.com');
        expect(bind.mock.calls[0][10]).toBe(3_221_225_472);
    });

    it('reports an oversized file before writing the gallery entry', async () => {
        const { response, prepare } = await createPublication(3_221_225_473);

        expect(response.status).toBe(413);
        expect(await response.json()).toEqual({ error: 'The video must be 3 GiB or smaller.' });
        expect(prepare).not.toHaveBeenCalled();
    });
});
