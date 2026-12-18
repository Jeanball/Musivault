import { Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { COVERS_DIR } from '../config/uploads.config';
import { logger } from '../config/logger.config';

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB, per cover image

// CSV files now carry base64 covers, so an export can be far larger than the
// old 5MB ceiling.
const MAX_CSV_FILE_SIZE = 50 * 1024 * 1024; // 50MB

// CSV import storage (in memory)
export const csvUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_CSV_FILE_SIZE }
});

// Maps a validated cover mimetype to the extension we store it under. Covers are served
// statically by extension (server.ts, `/uploads`), so the extension must come from this
// allowlist rather than the client-supplied filename, or a client-chosen extension (e.g.
// `.html`) gets served back with that content type regardless of what mimetype it declared.
const EXTENSION_BY_MIMETYPE: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp'
};

// Cover image storage (on disk)
const coverStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        cb(null, COVERS_DIR);
    },
    filename: (req, file, cb) => {
        const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
        cb(null, uniqueSuffix + EXTENSION_BY_MIMETYPE[file.mimetype]);
    }
});

const coverUpload = multer({
    storage: coverStorage,
    limits: { fileSize: MAX_FILE_SIZE },
    fileFilter: (req, file, cb) => {
        if (EXTENSION_BY_MIMETYPE[file.mimetype]) {
            cb(null, true);
        } else {
            cb(new Error('Only JPEG, PNG, and WebP images are allowed'));
        }
    }
});

/**
 * Accepts a single 'cover' image upload, mapping MulterError to a proper
 * status code (413 for oversized files, 400 otherwise) instead of letting it
 * bubble up as a generic 500.
 */
export const uploadCover = (req: Request, res: Response, next: NextFunction) => {
    coverUpload.single('cover')(req, res, (err: unknown) => {
        if (err instanceof multer.MulterError) {
            logger.warn({ err }, `[ManualAlbum] Multer error: ${err.code} (field: ${err.field})`);
            if (err.code === 'LIMIT_FILE_SIZE') {
                return res.status(413).json({ message: 'Cover image is too large. Maximum size is 5 MB.' });
            }
            return res.status(400).json({ message: `Upload error: ${err.message}` });
        }
        if (err) {
            logger.warn({ err }, "[ManualAlbum] Upload error");
            const message = err instanceof Error && err.message ? err.message : 'Invalid file upload';
            return res.status(400).json({ message });
        }
        next();
    });
};
