import { getPortalBaseUrl } from './mail.service.js';

/**
 * Professional HTML Email Templates for MIFL Portal (All Roles)
 */

const primaryColor = '#2563eb';
const secondaryColor = '#1e40af';
const successColor = '#16a34a';
const warningColor = '#d97706';
const dangerColor = '#dc2626';
const purpleColor = '#7c3aed';
const tealColor = '#0d9488';
const backgroundColor = '#f8fafc';
const textColor = '#1e293b';
const lightTextColor = '#64748b';

const baseStyles = `
    body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; line-height: 1.6; color: ${textColor}; background-color: ${backgroundColor}; margin: 0; padding: 0; }
    .container { max-width: 600px; margin: 20px auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1); }
    .header { background-color: ${primaryColor}; padding: 28px 30px; text-align: center; }
    .header h1 { color: #ffffff; margin: 0; font-size: 22px; letter-spacing: 0.5px; }
    .content { padding: 32px 36px; }
    .footer { background-color: #f1f5f9; padding: 18px 20px; text-align: center; font-size: 12px; color: ${lightTextColor}; }
    .button { display: inline-block; padding: 13px 26px; background-color: ${primaryColor}; color: #ffffff !important; text-decoration: none; border-radius: 8px; font-weight: bold; margin: 20px 0 8px 0; }
    .button:hover { background-color: ${secondaryColor}; }
    .info-box { background-color: #f0f9ff; border-left: 4px solid ${primaryColor}; padding: 14px 16px; margin: 18px 0; font-size: 14px; border-radius: 0 6px 6px 0; }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px; background-color: #e2e8f0; color: ${textColor}; }
    .field-label { font-weight: bold; color: ${lightTextColor}; font-size: 11px; text-transform: uppercase; letter-spacing: 0.5px; margin-top: 12px; display: block; }
    .field-value { font-weight: 600; color: ${textColor}; font-size: 15px; margin-bottom: 4px; }
`;

export function escapeHtml(value: unknown): string {
    if (value === null || value === undefined) return '';
    return String(value).replace(/[&<>"']/g, (ch) => {
        switch (ch) {
            case '&': return '&amp;';
            case '<': return '&lt;';
            case '>': return '&gt;';
            case '"': return '&quot;';
            case "'": return '&#39;';
            default: return ch;
        }
    });
}

function formatDate(value: unknown): string {
    if (!value) return '';
    const d = value instanceof Date ? value : new Date(String(value));
    if (Number.isNaN(d.getTime())) return escapeHtml(value);
    return d.toLocaleDateString('en-PK', { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatAmount(value: unknown): string {
    const num = typeof value === 'number' ? value : Number(value);
    if (Number.isNaN(num)) return '0';
    return num.toLocaleString('en-PK');
}

export function getDashboardUrl(role?: string, baseUrl?: string, customPath?: string): string {
    const origin = (baseUrl || getPortalBaseUrl()).replace(/\/+$/, '');
    if (customPath) {
        return `${origin}${customPath.startsWith('/') ? customPath : `/${customPath}`}`;
    }
    switch (role) {
        case 'admin':
            return `${origin}/protected/admin/index.html`;
        case 'teacher':
            return `${origin}/protected/teacher/index.html`;
        case 'parent':
            return `${origin}/protected/parent/index.html`;
        case 'student':
            return `${origin}/protected/student/index.html`;
        default:
            return `${origin}/home`;
    }
}

interface LayoutOptions {
    headerTitle: string;
    accentColor?: string;
    heading: string;
    bodyHtml: string;
    ctaLabel?: string;
    ctaUrl?: string;
    footerNote?: string;
}

function renderLayout(options: LayoutOptions): string {
    const accent = options.accentColor || primaryColor;
    const footerNote = options.footerNote || 'This is an automated message from The Memon Institute of Future Learning (MIFL). Please do not reply.';

    return `
        <!DOCTYPE html>
        <html>
        <head><meta charset="utf-8"><style>${baseStyles}</style></head>
        <body>
            <div class="container">
                <div class="header" style="background-color: ${accent};">
                    <h1>${escapeHtml(options.headerTitle)}</h1>
                </div>
                <div class="content">
                    <h2 style="color: ${accent}; margin-top: 0;">${escapeHtml(options.heading)}</h2>
                    ${options.bodyHtml}
                    ${options.ctaLabel && options.ctaUrl ? `
                        <div style="text-align: center;">
                            <a href="${escapeHtml(options.ctaUrl)}" class="button" style="background-color: ${accent};">${escapeHtml(options.ctaLabel)}</a>
                        </div>
                    ` : ''}
                </div>
                <div class="footer">
                    &copy; ${new Date().getFullYear()} MIFL — The Memon Institute of Future Learning. All rights reserved.<br>
                    ${escapeHtml(footerNote)}
                </div>
            </div>
        </body>
        </html>
    `;
}

export interface AcademicEmailData {
    title?: string;
    course?: string;
    className?: string;
    batch?: string;
    dueDate?: string | Date;
    examDate?: string | Date;
    description?: string;
    studentName?: string;
    maxPoints?: number;
    urlPath?: string;
}

export interface GradeEmailData {
    title: string;
    category?: string;
    score?: number | string;
    maxScore?: number | string;
    grade?: string;
    percentage?: number | string;
    feedback?: string;
    studentName?: string;
    course?: string;
    isParent?: boolean;
}

export interface FinanceEmailData {
    description?: string;
    amount?: number | string;
    totalAmount?: number | string;
    cumulativePaid?: number | string;
    remainingBalance?: number | string;
    dueDate?: string | Date;
    status?: string;
    paidDate?: string | Date;
    paymentMethod?: string;
    transactionId?: string;
    studentName?: string;
    remarks?: string;
    isParent?: boolean;
}

export interface EnrollmentEmailData {
    status: string;
    targetName: string;
    targetType?: string;
    applicantName?: string;
    remarks?: string;
    isAdminAlert?: boolean;
    isParent?: boolean;
    isTeacher?: boolean;
}

export interface NoticeEmailData {
    title: string;
    content: string;
    category?: string;
    priority?: string;
    authorName?: string;
    audience?: string;
}

export interface AccountUpdateData {
    role?: { from?: string; to: string };
    status?: { from?: string; to: string };
    summary?: string;
    details?: string;
}

export const emailTemplates = {
    /**
     * Signup Verification Email
     */
    verification: (name: string, url: string) => renderLayout({
        headerTitle: 'MIFL Portal',
        accentColor: primaryColor,
        heading: `Welcome, ${name}!`,
        bodyHtml: `
            <p>Thank you for joining the <strong>MIFL Educational Management System</strong>. We're excited to have you on board!</p>
            <p>To complete your registration and secure your account, please verify your email address by clicking the button below:</p>
            <div class="info-box">
                <p style="margin: 0;"><strong>Security Note:</strong> This verification link helps protect your account. If you didn't create an account, you can safely ignore this email.</p>
            </div>
            <p>Best regards,<br>The MIFL Team</p>
        `,
        ctaLabel: 'Verify Email Address',
        ctaUrl: url,
    }),

    /**
     * Welcome Email (sent after email verification)
     */
    welcome: (name: string, role?: string, baseUrl?: string) => renderLayout({
        headerTitle: 'MIFL Portal',
        accentColor: successColor,
        heading: `Your Account is Verified, ${name}!`,
        bodyHtml: `
            <p>Your email address has been verified and your <strong>MIFL${role ? ` (${escapeHtml(role)})` : ''}</strong> account is now active.</p>
            <p>You can now sign in to access your dashboard, courses, notifications, and messages.</p>
            <div class="info-box" style="border-left-color: ${successColor}; background-color: #f0fdf4;">
                <p style="margin: 0;"><strong>Tip:</strong> You can manage your email and in-app notification preferences anytime from your Profile settings.</p>
            </div>
        `,
        ctaLabel: 'Open Your Dashboard',
        ctaUrl: getDashboardUrl(role, baseUrl),
    }),

    /**
     * Password Reset Email
     */
    passwordReset: (url: string) => renderLayout({
        headerTitle: 'MIFL Security',
        accentColor: primaryColor,
        heading: 'Reset Your Password',
        bodyHtml: `
            <p>We received a request to reset the password for your MIFL account.</p>
            <p>Click the button below to choose a new password:</p>
            <div class="info-box" style="border-left-color: ${dangerColor}; background-color: #fef2f2;">
                <p style="margin: 0;"><strong>Warning:</strong> This link is valid for 1 hour only. If you did not request this, please ignore this email or contact support.</p>
            </div>
            <p>For your security, never share this link with anyone.</p>
        `,
        ctaLabel: 'Reset Password',
        ctaUrl: url,
    }),

    /**
     * Password Changed Confirmation Email
     */
    passwordChanged: (name?: string, baseUrl?: string) => renderLayout({
        headerTitle: 'MIFL Security',
        accentColor: successColor,
        heading: 'Password Changed Successfully',
        bodyHtml: `
            <p>Hello${name ? ` <strong>${escapeHtml(name)}</strong>` : ''},</p>
            <p>Your MIFL account password was successfully updated on <strong>${formatDate(new Date())}</strong>.</p>
            <div class="info-box" style="border-left-color: ${dangerColor}; background-color: #fef2f2;">
                <p style="margin: 0;"><strong>Didn't make this change?</strong> Reset your password immediately and contact the MIFL administration.</p>
            </div>
        `,
        ctaLabel: 'Sign In to Portal',
        ctaUrl: getDashboardUrl(undefined, baseUrl, '/api/auth/login'),
    }),

    /**
     * Account Created by Admin
     */
    accountCreated: (
        name: string,
        role: string,
        options?: { verificationUrl?: string; baseUrl?: string }
    ) => renderLayout({
        headerTitle: 'MIFL Portal',
        accentColor: primaryColor,
        heading: `Welcome to MIFL, ${name}!`,
        bodyHtml: `
            <p>An administrator has created a <strong>${escapeHtml(role)}</strong> account for you on the <strong>MIFL Educational Portal</strong>.</p>
            ${options?.verificationUrl
                ? '<p>Before signing in, please verify your email address using the button below:</p>'
                : '<p>Your account is ready. Please use the login link below to access your portal (use "Forgot Password" if you need to set a personal password):</p>'}
            <div class="info-box">
                <span class="field-label" style="margin-top: 0;">Assigned Role</span>
                <div class="field-value" style="text-transform: capitalize;">${escapeHtml(role)}</div>
            </div>
        `,
        ctaLabel: options?.verificationUrl ? 'Verify Email Address' : 'Go to Login',
        ctaUrl: options?.verificationUrl || getDashboardUrl(undefined, options?.baseUrl, '/api/auth/login'),
    }),

    /**
     * Account Role / Status Update Email
     */
    accountUpdated: (name: string, changes: AccountUpdateData, role?: string, baseUrl?: string) => {
        const isNegative = changes.status?.to === 'suspended' || changes.status?.to === 'inactive';
        const accent = isNegative ? dangerColor : primaryColor;
        return renderLayout({
            headerTitle: 'MIFL Account Notice',
            accentColor: accent,
            heading: changes.summary || 'Your Account Has Been Updated',
            bodyHtml: `
                <p>Hello <strong>${escapeHtml(name)}</strong>,</p>
                ${changes.details ? `<p>${escapeHtml(changes.details)}</p>` : ''}
                ${changes.role ? `
                    <span class="field-label">Role Change</span>
                    <div class="field-value">${escapeHtml(changes.role.from || 'Previous')} &rarr; ${escapeHtml(changes.role.to)}</div>
                ` : ''}
                ${changes.status ? `
                    <span class="field-label">Account Status</span>
                    <div class="field-value" style="text-transform: capitalize; color: ${accent};">${escapeHtml(changes.status.to)}</div>
                ` : ''}
                <div class="info-box" style="border-left-color: ${accent};">
                    <p style="margin: 0;">If you have any questions regarding this update, please contact the MIFL administration.</p>
                </div>
            `,
            ctaLabel: isNegative ? 'Contact Support / Portal' : 'Open Dashboard',
            ctaUrl: getDashboardUrl(changes.role?.to || role, baseUrl),
        });
    },

    /**
     * Academic Updates (Assignments, Materials, Quizzes, Exams, Submissions, Curriculum, Class/Course Assignment)
     */
    academicUpdate: (type: string, data: AcademicEmailData = {}, role?: string, baseUrl?: string) => {
        const displayTitle = data.title || type;
        const scheduleDate = data.dueDate || data.examDate;
        const dateLabel = data.examDate ? 'Exam Date' : 'Due Date';

        return renderLayout({
            headerTitle: 'MIFL Academic',
            accentColor: primaryColor,
            heading: type,
            bodyHtml: `
                <p>${data.description ? escapeHtml(data.description) : 'A new academic update has been posted in your MIFL portal.'}</p>

                <span class="field-label">Title</span>
                <div class="field-value">${escapeHtml(displayTitle)}</div>

                ${data.studentName ? `
                    <span class="field-label">Student</span>
                    <div class="field-value">${escapeHtml(data.studentName)}</div>
                ` : ''}

                ${data.course ? `
                    <span class="field-label">Course</span>
                    <div class="field-value">${escapeHtml(data.course)}</div>
                ` : ''}

                ${data.className ? `
                    <span class="field-label">Class</span>
                    <div class="field-value">${escapeHtml(data.className)}</div>
                ` : ''}

                ${data.batch ? `
                    <span class="field-label">Batch</span>
                    <div class="field-value">${escapeHtml(data.batch)}</div>
                ` : ''}

                ${data.maxPoints !== undefined ? `
                    <span class="field-label">Maximum Marks</span>
                    <div class="field-value">${escapeHtml(data.maxPoints)}</div>
                ` : ''}

                ${scheduleDate ? `
                    <span class="field-label">${dateLabel}</span>
                    <div class="field-value">${formatDate(scheduleDate)}</div>
                ` : ''}
            `,
            ctaLabel: 'View in Dashboard',
            ctaUrl: getDashboardUrl(role, baseUrl, data.urlPath),
        });
    },

    /**
     * Grade / Result Notification (Assignment Grade, Exam Result, Quiz Score — Student or Parent)
     */
    gradeUpdate: (data: GradeEmailData, role?: string, baseUrl?: string) => {
        const heading = data.isParent
            ? `${data.category || 'Academic'} Result — ${data.studentName || 'Your Child'}`
            : `${data.category || 'Academic'} Grade Published`;

        return renderLayout({
            headerTitle: 'MIFL Academic Results',
            accentColor: tealColor,
            heading,
            bodyHtml: `
                <p>${data.isParent
                    ? `A new academic result has been published for <strong>${escapeHtml(data.studentName || 'your child')}</strong>.`
                    : 'Your teacher has published a new grade/score on your MIFL portal.'}</p>

                <span class="field-label">Assessment</span>
                <div class="field-value">${escapeHtml(data.title)}</div>

                ${data.course ? `
                    <span class="field-label">Course</span>
                    <div class="field-value">${escapeHtml(data.course)}</div>
                ` : ''}

                ${data.score !== undefined ? `
                    <span class="field-label">Score</span>
                    <div class="field-value">${escapeHtml(data.score)}${data.maxScore !== undefined ? ` / ${escapeHtml(data.maxScore)}` : ''}${data.percentage !== undefined ? ` (${escapeHtml(data.percentage)}%)` : ''}</div>
                ` : ''}

                ${data.grade ? `
                    <span class="field-label">Grade</span>
                    <div class="field-value" style="color: ${tealColor};">${escapeHtml(data.grade)}</div>
                ` : ''}

                ${data.feedback ? `
                    <div class="info-box" style="border-left-color: ${tealColor}; background-color: #f0fdfa;">
                        <strong>Feedback / Remarks:</strong><br>${escapeHtml(data.feedback)}
                    </div>
                ` : ''}
            `,
            ctaLabel: 'View Full Results',
            ctaUrl: getDashboardUrl(role || (data.isParent ? 'parent' : 'student'), baseUrl),
        });
    },

    /**
     * Attendance Alert (Absent / Late — Student & Parent)
     */
    attendanceAlert: (
        childName: string,
        date: string | Date,
        options?: { status?: string; courseOrClass?: string; remarks?: string; isParent?: boolean; baseUrl?: string }
    ) => {
        const status = (options?.status || 'absent').toLowerCase();
        const isLate = status === 'late';
        const accent = isLate ? warningColor : dangerColor;
        const statusLabel = isLate ? 'Late' : 'Absent';
        const isParent = options?.isParent !== false;

        return renderLayout({
            headerTitle: 'MIFL Attendance',
            accentColor: accent,
            heading: `${statusLabel} Alert`,
            bodyHtml: `
                <p>${isParent
                    ? `This is to inform you that <strong>${escapeHtml(childName)}</strong> was marked <strong style="color: ${accent};">${statusLabel}</strong> on <strong>${formatDate(date)}</strong>.`
                    : `You were marked <strong style="color: ${accent};">${statusLabel}</strong> for the session on <strong>${formatDate(date)}</strong>.`}</p>

                ${options?.courseOrClass ? `
                    <span class="field-label">Class / Course</span>
                    <div class="field-value">${escapeHtml(options.courseOrClass)}</div>
                ` : ''}

                ${options?.remarks ? `
                    <div class="info-box" style="border-left-color: ${accent}; background-color: #fef2f2;">
                        <strong>Remarks:</strong> ${escapeHtml(options.remarks)}
                    </div>
                ` : ''}

                <p>If you believe this record needs correction or have already informed the institute, please contact your teacher or administration.</p>
            `,
            ctaLabel: 'View Attendance Records',
            ctaUrl: getDashboardUrl(isParent ? 'parent' : 'student', options?.baseUrl),
        });
    },

    /**
     * Finance Alert (Fee Voucher, Payment Receipt, Overdue Reminder)
     */
    financeAlert: (type: string, data: FinanceEmailData = {}, role?: string, baseUrl?: string) => {
        const isPaid = data.status === 'paid';
        const isPartial = data.status === 'partially_paid';
        const isOverdue = data.status === 'overdue';
        const accent = isPaid ? successColor : isOverdue ? dangerColor : warningColor;

        return renderLayout({
            headerTitle: 'MIFL Finance',
            accentColor: accent,
            heading: type,
            bodyHtml: `
                <p>${isPaid
                    ? 'Thank you! Your fee payment has been recorded on the MIFL portal.'
                    : isPartial
                        ? 'Thank you! A partial fee installment has been recorded on your MIFL account.'
                        : isOverdue
                            ? 'This is a reminder that a fee voucher is overdue. Please settle the balance at your earliest convenience.'
                            : 'A financial update has been recorded on your MIFL account.'}</p>

                ${data.studentName ? `
                    <span class="field-label">Student</span>
                    <div class="field-value">${escapeHtml(data.studentName)}</div>
                ` : ''}

                <span class="field-label">Description</span>
                <div class="field-value">${escapeHtml(data.description || type)}</div>

                ${data.amount !== undefined && data.amount !== null ? `
                    <span class="field-label">${isPartial ? 'Installment Recorded' : 'Amount'}</span>
                    <div class="field-value">PKR ${formatAmount(data.amount)}</div>
                ` : ''}

                ${data.cumulativePaid !== undefined && data.cumulativePaid !== null && data.totalAmount !== undefined && data.totalAmount !== null ? `
                    <span class="field-label">Cumulative Paid</span>
                    <div class="field-value">PKR ${formatAmount(data.cumulativePaid)} / PKR ${formatAmount(data.totalAmount)}</div>
                ` : ''}

                ${data.remainingBalance !== undefined && data.remainingBalance !== null ? `
                    <span class="field-label">Remaining Balance</span>
                    <div class="field-value" style="color: ${Number(data.remainingBalance) > 0 ? warningColor : successColor};">PKR ${formatAmount(data.remainingBalance)}</div>
                ` : ''}

                ${data.dueDate && !isPaid ? `
                    <span class="field-label">Due Date</span>
                    <div class="field-value" style="color: ${dangerColor};">${formatDate(data.dueDate)}</div>
                ` : ''}

                ${data.paidDate ? `
                    <span class="field-label">Payment Date</span>
                    <div class="field-value" style="color: ${successColor};">${formatDate(data.paidDate)}</div>
                ` : ''}

                ${data.paymentMethod ? `
                    <span class="field-label">Payment Method</span>
                    <div class="field-value" style="text-transform: capitalize;">${escapeHtml(data.paymentMethod)}</div>
                ` : ''}

                ${data.transactionId ? `
                    <span class="field-label">Reference / Transaction ID</span>
                    <div class="field-value">${escapeHtml(data.transactionId)}</div>
                ` : ''}

                ${data.remarks ? `
                    <div class="info-box" style="border-left-color: ${accent};">
                        <strong>Remarks:</strong> ${escapeHtml(data.remarks)}
                    </div>
                ` : ''}
            `,
            ctaLabel: 'View Fee Records',
            ctaUrl: getDashboardUrl(role || (data.isParent ? 'parent' : 'student'), baseUrl),
        });
    },

    /**
     * Enrollment Lifecycle Email (Applied, Approved, Rejected, Cancelled, Admin Review, Teacher/Parent Alert)
     */
    enrollmentUpdate: (data: EnrollmentEmailData, role?: string, baseUrl?: string) => {
        const statusLower = data.status.toLowerCase();
        const accent =
            statusLower === 'approved' ? successColor :
            statusLower === 'rejected' || statusLower === 'cancelled' ? dangerColor :
            primaryColor;

        const heading = data.isAdminAlert
            ? `Enrollment Request: ${data.status}`
            : data.isTeacher
                ? `New Student Enrolled`
                : data.isParent
                    ? `Child Enrollment ${data.status}`
                    : `Enrollment ${data.status}`;

        return renderLayout({
            headerTitle: 'MIFL Admissions & Enrollment',
            accentColor: accent,
            heading,
            bodyHtml: `
                ${data.applicantName ? `
                    <span class="field-label">Student / Applicant</span>
                    <div class="field-value">${escapeHtml(data.applicantName)}</div>
                ` : ''}

                <span class="field-label">${escapeHtml(data.targetType || 'Program')}</span>
                <div class="field-value">${escapeHtml(data.targetName)}</div>

                <span class="field-label">Status</span>
                <div class="field-value" style="color: ${accent}; text-transform: capitalize;">${escapeHtml(data.status)}</div>

                ${data.remarks ? `
                    <div class="info-box" style="border-left-color: ${accent};">
                        <strong>Note:</strong> ${escapeHtml(data.remarks)}
                    </div>
                ` : ''}
            `,
            ctaLabel: data.isAdminAlert ? 'Review in Admin Panel' : 'Open Dashboard',
            ctaUrl: getDashboardUrl(role || (data.isAdminAlert ? 'admin' : undefined), baseUrl),
        });
    },

    /**
     * Official Notice Board Email (Admin & Teacher Notices)
     */
    noticeAlert: (data: NoticeEmailData, role?: string, baseUrl?: string) => {
        const isUrgent = data.priority === 'urgent' || data.priority === 'high';
        const accent = isUrgent ? dangerColor : primaryColor;

        return renderLayout({
            headerTitle: 'MIFL Notice Board',
            accentColor: accent,
            heading: data.title,
            bodyHtml: `
                <div style="margin-bottom: 14px;">
                    ${data.category ? `<span class="badge">${escapeHtml(data.category)}</span> ` : ''}
                    ${data.priority ? `<span class="badge" style="background-color: ${isUrgent ? '#fee2e2' : '#dbeafe'}; color: ${accent};">${escapeHtml(data.priority)} priority</span>` : ''}
                </div>
                <div class="info-box" style="border-left-color: ${accent}; background-color: #f8fafc;">
                    ${escapeHtml(data.content).replace(/\n/g, '<br>')}
                </div>
                ${data.authorName ? `<p style="font-size: 13px; color: ${lightTextColor};">Posted by: <strong>${escapeHtml(data.authorName)}</strong></p>` : ''}
            `,
            ctaLabel: 'View Notice Board',
            ctaUrl: getDashboardUrl(role, baseUrl),
        });
    },

    /**
     * Offline Message Notification
     */
    offlineMessage: (senderName: string, preview: string, baseUrl?: string) => renderLayout({
        headerTitle: 'MIFL Chat',
        accentColor: purpleColor,
        heading: 'New Message',
        bodyHtml: `
            <p>You received a new message from <strong>${escapeHtml(senderName)}</strong>.</p>
            <div class="info-box" style="border-left-color: ${purpleColor}; background-color: #f5f3ff; font-style: italic;">
                "${escapeHtml(preview)}"
            </div>
        `,
        ctaLabel: 'Reply Now',
        ctaUrl: getDashboardUrl(undefined, baseUrl, '/protected/messages.html'),
    }),

    /**
     * Admin System Alert
     */
    adminAlert: (title: string, content: string, baseUrl?: string) => renderLayout({
        headerTitle: 'MIFL Admin',
        accentColor: primaryColor,
        heading: title,
        bodyHtml: `<p>${escapeHtml(content).replace(/\n/g, '<br>')}</p>`,
        ctaLabel: 'Go to Admin Panel',
        ctaUrl: getDashboardUrl('admin', baseUrl),
    }),

    /**
     * General Branded Notification (fallback so no email ever renders raw unstyled HTML)
     */
    generalNotification: (title: string, content: string, role?: string, baseUrl?: string) => renderLayout({
        headerTitle: 'MIFL Portal',
        accentColor: primaryColor,
        heading: title,
        bodyHtml: `<p>${escapeHtml(content).replace(/\n/g, '<br>')}</p>`,
        ctaLabel: 'Open Dashboard',
        ctaUrl: getDashboardUrl(role, baseUrl),
    }),

    /**
     * Email Change Intent (Sent to old email)
     */
    emailChangeIntent: (url: string) => renderLayout({
        headerTitle: 'MIFL Security',
        accentColor: primaryColor,
        heading: 'Email Change Request',
        bodyHtml: `
            <p>We received a request to change the email address for your MIFL account.</p>
            <p>To proceed with this change, please click the button below to verify your current access:</p>
            <div class="info-box">
                <p style="margin: 0;">If you did not request this change, please secure your account immediately by changing your password.</p>
            </div>
        `,
        ctaLabel: 'Verify Old Email',
        ctaUrl: url,
    }),

    /**
     * Email Change Verify (Sent to new email)
     */
    emailChangeVerify: (url: string) => renderLayout({
        headerTitle: 'MIFL Verification',
        accentColor: primaryColor,
        heading: 'Verify Your New Email',
        bodyHtml: `
            <p>You are receiving this because this email was provided as the new address for an MIFL account.</p>
            <p>Please click the button below to confirm this address and complete the update:</p>
        `,
        ctaLabel: 'Confirm New Email',
        ctaUrl: url,
    }),

    /**
     * Email Change Completed Confirmation (sent to old & new addresses)
     */
    emailChanged: (name: string, newEmail: string, isOldAddress = false, baseUrl?: string) => renderLayout({
        headerTitle: 'MIFL Security',
        accentColor: isOldAddress ? warningColor : successColor,
        heading: 'Email Address Updated',
        bodyHtml: `
            <p>Hello <strong>${escapeHtml(name)}</strong>,</p>
            <p>${isOldAddress
                ? `Your MIFL account email has been changed to <strong>${escapeHtml(newEmail)}</strong>.`
                : `This email address (<strong>${escapeHtml(newEmail)}</strong>) is now the active login and notification address for your MIFL account.`}</p>
            ${isOldAddress ? `
                <div class="info-box" style="border-left-color: ${dangerColor}; background-color: #fef2f2;">
                    <p style="margin: 0;"><strong>Didn't authorize this?</strong> Contact the MIFL administration immediately to recover your account.</p>
                </div>
            ` : ''}
        `,
        ctaLabel: 'Open MIFL Portal',
        ctaUrl: getDashboardUrl(undefined, baseUrl),
    }),
};
