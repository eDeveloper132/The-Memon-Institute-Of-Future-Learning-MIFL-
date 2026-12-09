import { describe, expect, it } from '@jest/globals';
import fs from 'fs';
import path from 'path';

/**
 * Strictly isolated verification tests for MIFL PWA Setup (Android, iOS, Windows, Vercel).
 * NEVER imports connectDB or touches the live MongoDB database.
 */

const rootDir = process.cwd();
const publicDir = path.join(rootDir, 'public');

function walkHtmlFiles(dir: string, out: string[] = []): string[] {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walkHtmlFiles(full, out);
        else if (entry.isFile() && entry.name.endsWith('.html')) out.push(full);
    }
    return out;
}

describe('PWA Setup (Manifest, Icons, Service Worker, Express & HTML)', () => {
    it('public/manifest.json is valid, preserves MIFL metadata, and every icon file exists on disk', () => {
        const manifestPath = path.join(publicDir, 'manifest.json');
        expect(fs.existsSync(manifestPath)).toBe(true);

        const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
        expect(manifest.id).toBe('/');
        expect(manifest.name).toBe('MIFL OFFICIAL');
        expect(manifest.short_name).toBe('MIFL');
        expect(manifest.start_url).toBe('/');
        expect(manifest.scope).toBe('/');
        expect(manifest.theme_color).toBe('#ffffff');
        expect(manifest.background_color).toBe('#ffffff');
        expect(manifest.prefer_related_applications).toBe(false);
        expect(Array.isArray(manifest.related_applications)).toBe(true);
        expect(Array.isArray(manifest.scope_extensions)).toBe(true);
        expect(Array.isArray(manifest.icons)).toBe(true);
        expect(manifest.icons.length).toBeGreaterThanOrEqual(112);

        // Must include Android 192x192 & 512x512 for both 'any' and 'maskable'
        expect(manifest.icons.some((i: any) => i.sizes === '192x192' && i.purpose === 'any')).toBe(true);
        expect(manifest.icons.some((i: any) => i.sizes === '192x192' && i.purpose === 'maskable')).toBe(true);
        expect(manifest.icons.some((i: any) => i.sizes === '512x512' && i.purpose === 'any')).toBe(true);
        expect(manifest.icons.some((i: any) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true);

        // Must include iOS & Windows icon sets
        expect(manifest.icons.some((i: any) => String(i.src).startsWith('/icons/ios/'))).toBe(true);
        expect(manifest.icons.some((i: any) => String(i.src).startsWith('/icons/windows/'))).toBe(true);

        // Every referenced icon src must exist under public/
        for (const icon of manifest.icons) {
            expect(icon.src.startsWith('/')).toBe(true);
            const diskPath = path.join(publicDir, icon.src.replace(/^\//, ''));
            expect(fs.existsSync(diskPath)).toBe(true);
        }
    });

    it('public/browserconfig.xml references existing Windows tile icons', () => {
        const xmlPath = path.join(publicDir, 'browserconfig.xml');
        expect(fs.existsSync(xmlPath)).toBe(true);

        const xml = fs.readFileSync(xmlPath, 'utf8');
        const matches = Array.from(xml.matchAll(/src="([^"]+)"/g)).map((m) => m[1]);
        expect(matches.length).toBe(4);
        for (const src of matches) {
            const diskPath = path.join(publicDir, String(src).replace(/^\//, ''));
            expect(fs.existsSync(diskPath)).toBe(true);
        }
    });

    it('public/sw.js precaches offline shell and NEVER caches /api/ or /protected/', () => {
        const swPath = path.join(publicDir, 'sw.js');
        expect(fs.existsSync(swPath)).toBe(true);

        const sw = fs.readFileSync(swPath, 'utf8');
        expect(sw).toContain("'/offline.html'");
        expect(sw).toContain("'/api/'");
        expect(sw).toContain("'/protected/'");
        expect(sw).toContain("'/home'");
        expect(sw).toContain('shouldNeverCache');
        expect(fs.existsSync(path.join(publicDir, 'offline.html'))).toBe(true);
        expect(fs.existsSync(path.join(publicDir, 'js', 'pwa-register.js'))).toBe(true);

        const offlineHtml = fs.readFileSync(path.join(publicDir, 'offline.html'), 'utf8');
        expect(offlineHtml).not.toContain('onclick=');
    });

    it('index.ts serves PWA static endpoints with proper headers before DB middleware while preserving /protected auth gates', () => {
        const indexTs = fs.readFileSync(path.join(rootDir, 'index.ts'), 'utf8');
        const securityTs = fs.readFileSync(path.join(rootDir, 'middlewares', 'security.ts'), 'utf8');
        const vercelJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8'));

        expect(indexTs).toContain('app.get("/manifest.json"');
        expect(indexTs).toContain('application/manifest+json');
        expect(indexTs).toContain('app.get("/sw.js"');
        expect(indexTs).toContain('Service-Worker-Allowed');
        expect(indexTs).toContain('app.use("/icons"');
        expect(indexTs.indexOf('app.get("/manifest.json"')).toBeLessThan(indexTs.indexOf('await connectDB()'));
        expect(indexTs.indexOf('app.use("/protected", authenticate)')).toBeLessThan(
            indexTs.indexOf('app.use(express.static(')
        );

        expect(securityTs).toContain('"worker-src"');
        expect(securityTs).toContain('"manifest-src"');
        expect(vercelJson.builds?.[0]?.config?.includeFiles).toBe('public/**');
    });

    it('every live HTML page under public/ includes manifest, iOS/Windows meta tags, and pwa-register.js', () => {
        const htmlFiles = walkHtmlFiles(publicDir);
        expect(htmlFiles.length).toBeGreaterThanOrEqual(55);

        for (const file of htmlFiles) {
            const html = fs.readFileSync(file, 'utf8');
            expect(html).toContain('<link rel="manifest" href="/manifest.json">');
            expect(html).toContain('<link rel="apple-touch-icon" sizes="180x180" href="/icons/ios/180.png">');
            expect(html).toContain('<meta name="msapplication-config" content="/browserconfig.xml">');
            expect(html).toContain('<script src="/js/pwa-register.js" defer></script>');
        }
    });
});
