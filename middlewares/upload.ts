import multer from 'multer';
import path from 'path';
import type { Request, Response, NextFunction, RequestHandler } from 'express';

// Use memory storage instead of disk for Vercel/Sanity compatibility
const storage = multer.memoryStorage();

const IMAGE_MIME_TYPES = [
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/gif',
    'image/webp',
];

const IMAGE_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);

const CHAT_MIME_TYPES = [
    ...IMAGE_MIME_TYPES,
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

const CHAT_EXTENSIONS = new Set([
    ...IMAGE_EXTENSIONS,
    '.pdf',
    '.doc',
    '.docx',
]);

export const VIDEO_MIME_TYPES = [
    'video/mp4',
    'video/webm',
    'video/ogg',
    'video/quicktime',
    'video/x-m4v',
];

export const VIDEO_EXTENSIONS = new Set([
    '.mp4',
    '.webm',
    '.ogv',
    '.mov',
    '.m4v',
]);

const MATERIAL_MIME_TYPES = [
    ...CHAT_MIME_TYPES,
    ...VIDEO_MIME_TYPES,
];

const MATERIAL_EXTENSIONS = new Set([
    ...CHAT_EXTENSIONS,
    ...VIDEO_EXTENSIONS,
]);

function createFileFilter(allowedMimes: string[], allowedExts: Set<string>, label: string) {
    return (_req: Request, file: Express.Multer.File, cb: multer.FileFilterCallback) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        const mimeAllowed = allowedMimes.includes(file.mimetype);
        const extAllowed = !ext || allowedExts.has(ext);

        if (mimeAllowed && extAllowed) {
            cb(null, true);
        } else {
            console.warn(`[Multer] Blocked invalid file: ${file.originalname} (${file.mimetype})`);
            cb(new Error(`Invalid file type (${file.mimetype}). Allowed: ${label}.`));
        }
    };
}

export const chatUpload = multer({
    storage,
    limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max for chat attachments
    fileFilter: createFileFilter(CHAT_MIME_TYPES, CHAT_EXTENSIONS, 'JPG, PNG, GIF, WEBP, PDF, DOC, DOCX'),
});

export const materialUpload = multer({
    storage,
    limits: { fileSize: 100 * 1024 * 1024 }, // Up to 100MB for recorded videos & study materials
    fileFilter: createFileFilter(
        MATERIAL_MIME_TYPES,
        MATERIAL_EXTENSIONS,
        'JPG, PNG, GIF, WEBP, PDF, DOC, DOCX, MP4, WEBM, OGV, MOV, M4V'
    ),
});

export const avatarUpload = multer({
    storage,
    limits: { fileSize: 5 * 1024 * 1024 }, // 5MB max, images only for avatars
    fileFilter: createFileFilter(IMAGE_MIME_TYPES, IMAGE_EXTENSIONS, 'JPG, PNG, GIF, WEBP images only'),
});

/**
 * Wraps a multer middleware so file size / invalid MIME errors return clean 400 JSON responses
 * instead of falling through to Express HTML 500 error pages.
 */
export function withUploadErrorHandling(uploadMiddleware: RequestHandler): RequestHandler {
    return (req: Request, res: Response, next: NextFunction) => {
        uploadMiddleware(req, res, (err: unknown) => {
            if (!err) return next();

            if (err instanceof multer.MulterError) {
                if (err.code === 'LIMIT_FILE_SIZE') {
                    return res.status(400).json({ message: 'File is too large. Please upload a smaller file.' });
                }
                return res.status(400).json({ message: err.message });
            }

            const message = err instanceof Error ? err.message : 'File upload rejected';
            return res.status(400).json({ message });
        });
    };
}
