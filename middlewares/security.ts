import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const helmet = require('helmet');

import mongoSanitize from 'express-mongo-sanitize';
import hpp from 'hpp';
import type { Request, Response, NextFunction } from 'express';

/**
 * Security middleware suite
 * - Helmet for HTTP headers
 * - Custom NoSQL injection protection (Express 5 compatible)
 * - HPP to prevent HTTP Parameter Pollution
 */

// Custom middleware to handle NoSQL injection in Express 5
const nosqlSanitize = (req: Request, res: Response, next: NextFunction) => {
    console.log(`[Security] Sanitizing request: ${req.method} ${req.url}`);
    if (req.body) mongoSanitize.sanitize(req.body);
    if (req.params) mongoSanitize.sanitize(req.params);
    if (req.query) mongoSanitize.sanitize(req.query);
    next();
};

export const securityMiddleware = [
    // 1. Set security HTTP headers with custom CSP for CDNs
    helmet({
        contentSecurityPolicy: {
            directives: {
                ...helmet.contentSecurityPolicy.getDefaultDirectives(),
                "script-src": ["'self'", "'unsafe-inline'", "cdn.tailwindcss.com", "https://vercel.live", "https://cdn.socket.io", "cdnjs.cloudflare.com"],
                "style-src": ["'self'", "'unsafe-inline'", "cdnjs.cloudflare.com", "https://fonts.googleapis.com"],
                "img-src": ["'self'", "data:", "https:"],
                "media-src": ["'self'", "https:", "blob:"],
                "connect-src": ["'self'", "https://vercel.live", "https://*.vercel.live", "wss://*.vercel.app", "https://cdn.socket.io"],
                "font-src": ["'self'", "https://fonts.gstatic.com", "cdnjs.cloudflare.com"],
                "frame-src": ["'self'", "https://vercel.live", "https://www.youtube.com", "https://www.youtube-nocookie.com", "https://player.vimeo.com", "https://drive.google.com"],
                "worker-src": ["'self'"],
                "manifest-src": ["'self'"],
            },
        },
    }),

    // 2. Data sanitization against NoSQL query injection (Express 5 compatible)
    nosqlSanitize,

    // 3. Prevent HTTP Parameter Pollution
    hpp(),

    // 4. Custom security headers
    (req: Request, res: Response, next: NextFunction) => {
        res.setHeader('X-Frame-Options', 'SAMEORIGIN');
        next();
    }
];
