import express from "express"
import dotenv from "dotenv"
import cors from "cors"
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import path from 'path';

// Config
import { connectDB } from "./config/database.config"
import { VERSION, NODE_ENV, IMAGE_TAG, getBuildInfo } from "./config/version.config"
import { logger } from "./config/logger.config"
import { allowsLocalNetworkOrigins, getCorsOrigins, isLocalNetworkOrigin, isSameOriginRequest } from "./config/cors.config"
import { ensureUploadDirs } from "./config/uploads.config"
import { logAuthConfigWarnings } from "./config/auth.config"

// Routes
import usersRoute from "./routes/users.route"
import discogsRoute from './routes/discogs.route'
import discogsAccountRoute from './routes/discogsAccount.route'
import discogsSyncRoute from './routes/discogsSync.route'
import wantlistRoute from './routes/wantlist.route'
import authRoute from './routes/auth.route'
import collectionRoute from './routes/collection.route'
import publicRoute from './routes/public.route'
import preferencesRoute from './routes/preferences.route'
import adminRoute from './routes/admin.route'
import customFieldsRoute from './routes/customFields.route'
import systemRoute from './routes/system.route'
import discoverRoute from './routes/discover.route'
import spotifyRoute from './routes/spotify.route'
import notificationsRoute from './routes/notifications.route'

// Scripts
import { seedAdminUser } from "./scripts/seed"
import { runPendingMigrations } from "./scripts/migration-runner"
import { startTaskScheduler } from "./services/taskScheduler.service"

dotenv.config()

const bootStartedAt = Date.now();

// ============================================================================
// EXPRESS APP SETUP
// ============================================================================

const app = express()

// Identity first: this is what you look for when opening a container's logs.
logger.info(`Musivault API v${VERSION} (channel: ${IMAGE_TAG})`);
void getBuildInfo().then(({ commitSha, dirty }) => {
    const commit = commitSha ? `${commitSha.substring(0, 7)}${dirty ? '+changes' : ''}` : 'unknown';
    logger.info(`env=${NODE_ENV} commit=${commit} node=${process.version}`);
});

// Trust proxy setting for Docker environments (behind Nginx)
const trustProxy = process.env.NODE_ENV === 'production' || process.env.TRUST_PROXY === 'true';
if (trustProxy) {
    app.set('trust proxy', 1);
}
logger.info(`trust proxy: ${trustProxy ? 'enabled' : 'disabled'}`);

const PORT = parseInt(process.env.PORT || '5001', 10);

const corsOrigins = getCorsOrigins();
const acceptLocalNetwork = allowsLocalNetworkOrigins();
// Resolved rather than raw: getCorsOrigins branches on NODE_ENV, and this is
// the first thing worth checking when the frontend hits a CORS block.
logger.info(`cors origins: ${corsOrigins === true ? 'any' : corsOrigins.length ? corsOrigins.join(', ') : 'none (same-origin only; set CORS_ORIGINS for a cross-origin deployment)'}${acceptLocalNetwork ? ' (and any localhost or LAN origin)' : ''}`);
logAuthConfigWarnings();

app.use(cors((req, callback) => {
    const origin = req.headers.origin;
    const allowed = corsOrigins === true
        || !origin
        // Browsers send Origin on same-origin POSTs too (login), so same-origin is checked here, not assumed.
        || isSameOriginRequest(origin, req.headers.host)
        || corsOrigins.includes(origin)
        || (acceptLocalNetwork && isLocalNetworkOrigin(origin));
    if (allowed) callback(null, { origin: true, credentials: true });
    else callback(new Error('Not allowed by CORS'));
}))

app.use(express.json());
app.use(cookieParser())
app.use(helmet());

// Version middleware
app.use((req, res, next) => {
    res.setHeader('X-App-Version', VERSION);
    next();
});

// ============================================================================
// ROUTES
// ============================================================================

app.use('/api/users', usersRoute);
app.use('/api/discogs', discogsRoute);
app.use('/api/discogs-account', discogsAccountRoute);
app.use('/api/discogs-sync', discogsSyncRoute);
app.use('/api/wantlist', wantlistRoute);
app.use('/api/auth', authRoute);
app.use('/api/collection', collectionRoute)
app.use('/api/public', publicRoute)
app.use('/api/discover', discoverRoute)
app.use('/api/spotify', spotifyRoute)
app.use('/api/preferences', preferencesRoute)
app.use('/api/custom-fields', customFieldsRoute)
app.use('/api/notifications', notificationsRoute)
app.use('/api/admin', adminRoute)

// Serve uploaded files (cover images for manual albums)
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// Version & health endpoints
app.use('/api', systemRoute);

// ============================================================================
// SERVER STARTUP & MIGRATIONS
// ============================================================================

ensureUploadDirs();

connectDB().then(async () => {
    // 1. Run all pending migrations automatically
    logger.info('running startup migrations...');
    await runPendingMigrations();

    // 2. Seeding
    await seedAdminUser();

    // 3. Start the background scheduler before listening. It logs on start, and
    //    doing it after app.listen() would print it *before* the ready line
    //    below, since that one runs in an async callback.
    startTaskScheduler();

    // 4. Accept traffic
    const server = app.listen(PORT, '0.0.0.0', () => {
        logger.info(`listening on 0.0.0.0:${PORT} - ready in ${Date.now() - bootStartedAt}ms`);
    });
    server.setTimeout(3600000); // 1 hour timeout for long imports
});