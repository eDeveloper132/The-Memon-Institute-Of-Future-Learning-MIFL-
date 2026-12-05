import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import chalk from 'chalk';

/**
 * Interface for email options
 */
export interface MailOptions {
    to?: string | string[];
    cc?: string | string[];
    bcc?: string | string[];
    replyTo?: string;
    subject: string;
    text?: string;
    html?: string;
}

const BCC_BATCH_SIZE = 45;

/**
 * Resolve the canonical public portal base URL for email CTA links.
 * Priority: FRONTEND_URL -> APP_URL -> VERCEL_PROJECT_PRODUCTION_URL -> VERCEL_URL -> request host -> localhost fallback.
 */
export function getPortalBaseUrl(requestHost?: string, protocol?: string): string {
    const raw =
        process.env.FRONTEND_URL?.trim() ||
        process.env.APP_URL?.trim() ||
        process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() ||
        process.env.VERCEL_URL?.trim();

    if (raw) {
        const withProtocol = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
        return withProtocol.replace(/\/+$/, '');
    }

    if (requestHost) {
        const cleanProto = (protocol || 'https').split(',')[0]?.trim() || 'https';
        return `${cleanProto}://${requestHost}`.replace(/\/+$/, '');
    }

    return `http://localhost:${process.env.PORT || '2500'}`;
}

/**
 * Mail Service
 * Handles sending emails using pooled Nodemailer (Vercel serverless & Gmail friendly)
 */
class MailService {
    private transporter: Transporter | null = null;

    private hasCredentials(): boolean {
        return Boolean(
            (process.env.SMTP_USER || process.env.mail_name) &&
            (process.env.SMTP_PASS || process.env.mail_pass)
        );
    }

    private getFromEmail(): string {
        return process.env.MAIL_FROM || process.env.SMTP_USER || process.env.mail_name || 'support@mifl.edu';
    }

    /**
     * Lazily initializes a pooled Nodemailer transporter to avoid cold-start overhead on Vercel.
     */
    private getTransporter(): Transporter {
        if (this.transporter) {
            return this.transporter;
        }

        const user = process.env.SMTP_USER || process.env.mail_name;
        const pass = process.env.SMTP_PASS || process.env.mail_pass;

        if (process.env.SMTP_HOST) {
            const port = parseInt(process.env.SMTP_PORT || '587', 10);
            const secure = process.env.SMTP_SECURE === 'true' || port === 465;
            this.transporter = nodemailer.createTransport({
                host: process.env.SMTP_HOST,
                port,
                secure,
                pool: true,
                maxConnections: 3,
                maxMessages: 100,
                auth: { user, pass },
            });
        } else {
            this.transporter = nodemailer.createTransport({
                service: 'gmail',
                pool: true,
                maxConnections: 3,
                maxMessages: 100,
                auth: { user, pass },
            });
        }

        return this.transporter;
    }

    /**
     * Sends a single email
     */
    public async sendMail(options: MailOptions): Promise<void> {
        if (!this.hasCredentials()) {
            console.warn(chalk.yellow(`[Mail] SMTP credentials not configured; skipped email: ${options.subject}`));
            return;
        }

        const fromEmail = this.getFromEmail();
        const targetLabel = Array.isArray(options.to)
            ? options.to.join(', ')
            : options.to || (options.bcc ? `BCC(${Array.isArray(options.bcc) ? options.bcc.length : 1})` : 'unknown');

        try {
            console.log(chalk.blue(`[Mail] Sending email to: ${targetLabel} (Subject: ${options.subject})`));

            const transporter = this.getTransporter();
            const info = await transporter.sendMail({
                from: `"MIFL Portal" <${fromEmail}>`,
                ...options,
            });

            console.log(chalk.green(`[Mail] Email sent! MessageId: ${info.messageId}`));
        } catch (error: unknown) {
            const err = error as { message?: string; response?: string };
            console.error(chalk.red(`[Mail] Failed to send email to ${targetLabel}:`), err?.message || error);
            if (err?.response) {
                console.error(chalk.red(`[Mail] SMTP Response: ${err.response}`));
            }
            throw error;
        }
    }

    /**
     * Sends an identical announcement email to many recipients using BCC batches.
     * Fast on Vercel serverless and preserves Gmail daily message limits.
     */
    public async sendBccMail(options: {
        bcc: string[];
        subject: string;
        html?: string;
        text?: string;
        to?: string;
    }): Promise<number> {
        const uniqueEmails = Array.from(
            new Set(
                options.bcc
                    .map((email) => email.trim().toLowerCase())
                    .filter((email) => email.length > 3 && email.includes('@'))
            )
        );

        if (uniqueEmails.length === 0) {
            return 0;
        }

        const fromEmail = this.getFromEmail();
        let deliveredCount = 0;

        for (let i = 0; i < uniqueEmails.length; i += BCC_BATCH_SIZE) {
            const batch = uniqueEmails.slice(i, i + BCC_BATCH_SIZE);
            const mailPayload: MailOptions = {
                to: options.to || fromEmail,
                bcc: batch,
                subject: options.subject,
            };
            if (options.html !== undefined) mailPayload.html = options.html;
            if (options.text !== undefined) mailPayload.text = options.text;

            await this.sendMail(mailPayload);
            deliveredCount += batch.length;
        }

        return deliveredCount;
    }

    /**
     * Sends a welcome email (backward-compatible helper)
     */
    public async sendWelcomeEmail(to: string, name: string): Promise<void> {
        const safeName = name.replace(/[&<>"']/g, (ch) => {
            const map: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
            return map[ch] || ch;
        });
        const html = `
            <h1>Welcome to MIFL, ${safeName}!</h1>
            <p>Your account is now verified and active. We're glad to have you on board.</p>
        `;
        await this.sendMail({ to, subject: 'Welcome to MIFL Portal', html });
    }
}

export const mailService = new MailService();
