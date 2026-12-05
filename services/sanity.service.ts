import { createClient, type SanityClient } from '@sanity/client';
import chalk from 'chalk';

/**
 * Shared service for interacting with Sanity.io for asset storage
 * Lazily initialized, validates credentials, sanitizes filenames, and supports safe asset cleanup.
 */

let cachedClient: SanityClient | null = null;

function getSanityConfig() {
    const projectId = process.env.SANITY_PROJECT_ID?.trim();
    const dataset = process.env.SANITY_DATASET?.trim();
    const token = process.env.SANITY_API_TOKEN?.trim();
    return { projectId, dataset, token };
}

function getSanityClient(): SanityClient {
    if (cachedClient) return cachedClient;

    const { projectId, dataset, token } = getSanityConfig();
    if (!projectId || !dataset || !token) {
        throw new Error('Sanity asset storage is not configured (missing SANITY_PROJECT_ID, SANITY_DATASET, or SANITY_API_TOKEN)');
    }

    cachedClient = createClient({
        projectId,
        dataset,
        token,
        useCdn: false,
        apiVersion: '2023-05-03',
    });

    return cachedClient;
}

export function sanitizeFilename(filename: string): string {
    const cleaned = (filename || 'upload')
        .replace(/[/\\?%*:|"<>]/g, '_')
        .replace(/\s+/g, '_')
        .slice(0, 120);
    return cleaned || 'upload';
}

/**
 * Extracts a Sanity asset document _id from a cdn.sanity.io asset URL.
 * Example image URL: https://cdn.sanity.io/images/<proj>/<dataset>/<hash>-<WxH>.<ext> -> image-<hash>-<WxH>-<ext>
 * Example file URL:  https://cdn.sanity.io/files/<proj>/<dataset>/<hash>.<ext>       -> file-<hash>-<ext>
 */
export function extractSanityAssetId(url?: string | null): string | null {
    if (!url || typeof url !== 'string') return null;
    try {
        const parsed = new URL(url);
        if (parsed.hostname !== 'cdn.sanity.io') return null;
        const segments = parsed.pathname.split('/').filter(Boolean);
        // [images|files, projectId, dataset, filename]
        if (segments.length < 4) return null;
        const kind = segments[0];
        const filename = segments[3];
        if (!filename) return null;

        const lastDot = filename.lastIndexOf('.');
        if (lastDot <= 0) return null;
        const base = filename.slice(0, lastDot);
        const ext = filename.slice(lastDot + 1).toLowerCase();

        if (kind === 'images') return `image-${base}-${ext}`;
        if (kind === 'files') return `file-${base}-${ext}`;
        return null;
    } catch {
        return null;
    }
}

export function isSafeAssetUrl(url: string): boolean {
    if (!url || typeof url !== 'string') return false;
    try {
        const parsed = new URL(url.trim());
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
        // Prefer Sanity CDN for uploaded assets; block javascript:/data:/file:
        const { projectId } = getSanityConfig();
        if (parsed.hostname === 'cdn.sanity.io') {
            if (projectId) {
                const segments = parsed.pathname.split('/').filter(Boolean);
                return segments[1] === projectId;
            }
            return true;
        }
        return parsed.protocol === 'https:';
    } catch {
        return false;
    }
}

export const sanityService = {
    isConfigured: (): boolean => {
        const { projectId, dataset, token } = getSanityConfig();
        return Boolean(projectId && dataset && token);
    },

    /**
     * Upload a file or image to Sanity
     */
    uploadAsset: async (buffer: Buffer, filename: string, contentType: string) => {
        try {
            const client = getSanityClient();
            const assetType = contentType.startsWith('image/') ? 'image' : 'file';
            const safeName = sanitizeFilename(filename);

            console.log(chalk.blue(`[Sanity Service] Uploading ${assetType}: ${safeName}...`));

            const asset = await client.assets.upload(assetType, buffer, {
                filename: safeName,
                contentType,
            });

            console.log(chalk.green(`[Sanity Service] Upload successful: ${asset.url}`));
            return asset;
        } catch (error) {
            console.error(chalk.red('[Sanity Service] Upload failed:'), error);
            throw error;
        }
    },

    /**
     * Best-effort cleanup of a Sanity asset by its CDN URL.
     * Never throws so caller DB operations remain reliable.
     */
    deleteAssetByUrl: async (url?: string | null): Promise<boolean> => {
        if (!url || !sanityService.isConfigured()) return false;
        const assetId = extractSanityAssetId(url);
        if (!assetId) return false;

        try {
            const client = getSanityClient();
            await client.delete(assetId);
            console.log(chalk.green(`[Sanity Service] Deleted orphaned asset: ${assetId}`));
            return true;
        } catch (error) {
            console.warn(chalk.yellow(`[Sanity Service] Asset cleanup skipped for ${assetId}:`), (error as Error)?.message || error);
            return false;
        }
    },
};
