import { clipRoutes, clipUploadRoutes, cleanupClips } from './routes/clips';
import { imageRoutes, imageUploadRoutes, cleanupImages } from './routes/images';
// src/index.ts
import { Hono } from 'hono';
import { uploadRoutes } from './routes/upload';
import { drawingUploadRoutes } from './routes/drawingUpload';
import { textureRoutes } from './routes/textures';
import { drawingRoutes } from './routes/drawings';
import { authRoutes } from './routes/auth';
import { myVideoRoutes, videoRoutes } from './routes/videos';
import { videoUploadRoutes } from './routes/videoUpload';
import { audioRoutes } from './routes/audios';
import { audioUploadRoutes } from './routes/audioUpload';
import { presetRoutes } from './routes/presets';
import { verifySession } from './middleware/session';
import type { AppEnv } from './types/hono';
import { isAdminRequest, queryAccessibleRows } from './utils/resourceAccess';
import { getCorsHeaders, handleCorsPreflightRequest } from './utils/cors';
import { jsonResponse } from './utils/response';
import { buildTextureFamilySummaries, decorateTextureFamilyRoot } from './utils/textureFamilies';

const app = new Hono<AppEnv>();

// CORS middleware - must handle credentials for cross-site cookies
app.use('*', async (c, next) => {
    const allowedOrigins = c.env.CORS_ORIGINS?.split(',') || [
        'https://slyce.rivvon.ca',
        'https://rivvon.ca',
        'http://localhost:5173',
        'http://localhost:5174',
        'http://127.0.0.1:5173',
        'http://127.0.0.1:5174',
        'http://127.0.0.1:5175',
        'http://127.0.0.1:5176',
        'http://127.0.0.1:5177',
    ];

    const origin = c.req.header('Origin');
    const isGalleryRead = ['GET', 'HEAD'].includes(c.req.method);
    const isGalleryPreflight = c.req.method === 'OPTIONS'
        && ['GET', 'HEAD'].includes(c.req.header('Access-Control-Request-Method') || '');
    const isGalleryMetadata = /^\/videos(?:\/[^/]+)?$/.test(c.req.path);
    const isPortfolioOrigin = origin && c.env.VIDEO_GALLERY_CORS_ORIGINS?.split(',').includes(origin);
    if (isGalleryMetadata && isGalleryPreflight && isPortfolioOrigin) {
        return c.body(null, 204, {
            'Access-Control-Allow-Origin': origin,
            'Access-Control-Allow-Methods': 'GET, HEAD',
            'Vary': 'Origin, Access-Control-Request-Method',
        });
    }

    const preflightResponse = handleCorsPreflightRequest(c.req.raw, allowedOrigins);
    if (preflightResponse) {
        return preflightResponse;
    }

    await next();

    if (isGalleryMetadata && isGalleryRead) {
        c.res.headers.append('Vary', 'Origin');
        if (isPortfolioOrigin) c.res.headers.set('Access-Control-Allow-Origin', origin);
    }

    // Add CORS headers to all responses
    if (origin && allowedOrigins.includes(origin)) {
        const headers = getCorsHeaders(origin, allowedOrigins);
        for (const [headerName, headerValue] of Object.entries(headers)) {
            if (typeof headerValue === 'string') {
                c.res.headers.set(headerName, headerValue);
            }
        }
    }
});

// Health check
app.get('/', () => jsonResponse({ status: 'ok', service: 'rivvon-api' }));

// Mount auth routes (Google OAuth)
app.route('/api/auth', authRoutes);

// Get textures owned by current user, or all textures for admins (authenticated via session cookie)
app.get('/my-textures', verifySession, async (c) => {
    const auth = c.get('auth');
    const limit = parseInt(c.req.query('limit') || '50');
    const offset = parseInt(c.req.query('offset') || '0');

    const isAdmin = isAdminRequest(auth, c.env.ADMIN_USERS);

    const baseQuery = `
        SELECT 
            ts.id, ts.parent_texture_set_id, ts.name, ts.description, ts.thumbnail_url,
            ts.tile_resolution, ts.tile_count, ts.layer_count,
            ts.cross_section_type, ts.frame_interpolation_factor, ts.storage_provider, ts.status, ts.is_public,
            ts.created_at, ts.updated_at,
            u.google_id as owner_google_id,
            (SELECT COALESCE(SUM(file_size), 0) FROM texture_tiles WHERE texture_set_id = ts.id) as total_size_bytes
        FROM texture_sets ts
        LEFT JOIN users u ON ts.owner_id = u.id
    `;

    const textures = await queryAccessibleRows<any>(c.env.DB, baseQuery, auth, c.env.ADMIN_USERS, {
        ownerColumn: 'ts.owner_id',
        orderBy: 'ts.created_at DESC',
    });

    const families = buildTextureFamilySummaries(textures);
    const pagedFamilies = families.slice(offset, offset + limit).map((family) => decorateTextureFamilyRoot(family));

    return c.json({
        textures: pagedFamilies,
        pagination: { limit, offset, total: families.length },
        scope: isAdmin ? 'admin-all' : 'owner',
    });
});

// Mount routes
// /textures - public read-only endpoints
// /texture-set - authenticated write operations
app.route('/texture-set', uploadRoutes);
app.route('/drawing', drawingUploadRoutes);
app.route('/textures', textureRoutes);
app.route('/drawings', drawingRoutes);
app.route('/videos', videoRoutes);
app.route('/my-videos', myVideoRoutes);
app.route('/video', videoUploadRoutes);
app.route('/audios', audioRoutes);
app.route('/audio', audioUploadRoutes);
app.route('/presets', presetRoutes);
app.route('/clips', clipRoutes);
app.route('/clip', clipUploadRoutes);
app.route('/images', imageRoutes);
app.route('/image', imageUploadRoutes);

export default {
    fetch: app.fetch,
    scheduled(_event: ScheduledEvent, env: AppEnv['Bindings'], context: ExecutionContext) {
        context.waitUntil(Promise.allSettled([cleanupImages(env), cleanupClips(env)]));
    },
};
