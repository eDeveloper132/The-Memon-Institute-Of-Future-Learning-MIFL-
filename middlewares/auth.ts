import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';
import { User } from '../schemas/models/user.model.js';

interface AuthRequest extends Request {
    user?: any;
}

/**
 * Retrieve the configured JWT signing secret.
 * Fails closed whenever JWT_SECRET is missing outside test runs — NEVER falls back to a hardcoded literal like 'secret'.
 */
export function getJwtSecret(): string {
    const secret = process.env.JWT_SECRET?.trim();
    if (secret && secret.length > 0) {
        return secret;
    }
    if (process.env.NODE_ENV === 'test') {
        return 'mifl-isolated-test-jwt-secret';
    }
    throw new Error('FATAL: JWT_SECRET environment variable is required and must not be empty');
}

/**
 * Middleware to verify JWT tokens AND enforce live account status & role from DB.
 * Immediately invalidates sessions for suspended/inactive users or role changes.
 */
export const authenticate = async (req: AuthRequest, res: Response, next: NextFunction) => {
    const token = req.cookies?.token || req.headers.authorization?.split(' ')[1];

    if (!token) {
        console.log(`[Auth] No token found for ${req.url}`);
        if (req.accepts('html') && !req.originalUrl.startsWith('/api/')) {
            return res.redirect('/api/auth/login');
        }
        return res.status(401).json({ message: 'Authentication required' });
    }

    try {
        const decoded = jwt.verify(token, getJwtSecret()) as { id?: string; role?: string };
        if (!decoded?.id) {
            throw new Error('Malformed token payload');
        }

        const liveUser = await User.findById(decoded.id).select('role status');
        if (!liveUser) {
            res.cookie('token', '', { maxAge: 1, path: '/' });
            if (req.accepts('html') && !req.originalUrl.startsWith('/api/')) {
                return res.redirect('/api/auth/login');
            }
            return res.status(401).json({ message: 'Account not found or revoked' });
        }

        if (liveUser.status !== 'active') {
            res.cookie('token', '', { maxAge: 1, path: '/' });
            if (req.accepts('html') && !req.originalUrl.startsWith('/api/')) {
                return res.redirect('/api/auth/login');
            }
            return res.status(403).json({ message: `Account is ${liveUser.status}. Access revoked.` });
        }

        req.user = {
            ...decoded,
            id: String(decoded.id),
            role: liveUser.role,
            status: liveUser.status,
        };
        next();
    } catch (error) {
        console.error(`[Auth] Token verification failed: ${error}`);
        res.cookie('token', '', { maxAge: 1, path: '/' });

        if (req.accepts('html') && !req.originalUrl.startsWith('/api/')) {
            return res.redirect('/api/auth/login');
        }
        return res.status(401).json({ message: 'Invalid or expired token' });
    }
};

/**
 * Middleware to restrict access based on verified live roles
 */
export const authorize = (...roles: string[]) => {
    return (req: AuthRequest, res: Response, next: NextFunction) => {
        if (!req.user || !roles.includes(req.user.role)) {
            console.log(`[Auth] Authorization failed for ${req.url}. User role: ${req.user?.role}, Required roles: ${roles}`);
            if (req.accepts('html') && !req.originalUrl.startsWith('/api/')) {
                return res.status(403).send('<h1>403 Forbidden - Permission Denied</h1>');
            }
            return res.status(403).json({ message: 'Permission denied' });
        }
        next();
    };
};
