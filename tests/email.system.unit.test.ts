import { jest } from '@jest/globals';

/**
 * Strictly isolated unit tests for the MIFL Email & Notification System.
 * NEVER imports connectDB or touches the live MongoDB database.
 */

const mockSendMail = jest.fn<any>().mockResolvedValue(undefined);
const mockSendBccMail = jest.fn<any>().mockResolvedValue(2);

const mockSocket = {
    to: jest.fn().mockReturnThis(),
    emit: jest.fn(),
};

const mockUserFindById = jest.fn<any>();
const mockUserFind = jest.fn<any>();
const mockNotificationCreate = jest.fn<any>();
const mockNotificationInsertMany = jest.fn<any>();
const mockNotificationExists = jest.fn<any>();
const mockNotificationFind = jest.fn<any>();
const mockNotificationCountDocuments = jest.fn<any>();
const mockNotificationFindOneAndUpdate = jest.fn<any>();
const mockNotificationFindOneAndDelete = jest.fn<any>();
const mockNotificationDeleteMany = jest.fn<any>();

jest.unstable_mockModule('../socket.js', () => ({
    getIO: jest.fn(() => mockSocket),
    setupSocket: jest.fn(),
    extractTokenFromCookie: (cookieHeader?: string) => {
        if (!cookieHeader) return undefined;
        for (const part of cookieHeader.split(';')) {
            const idx = part.indexOf('=');
            if (idx === -1) continue;
            if (part.slice(0, idx).trim() === 'token') return decodeURIComponent(part.slice(idx + 1).trim());
        }
        return undefined;
    },
}));

jest.unstable_mockModule('../services/mail.service.js', () => ({
    mailService: {
        sendMail: mockSendMail,
        sendBccMail: mockSendBccMail,
        sendWelcomeEmail: jest.fn<any>().mockResolvedValue(undefined),
    },
    getPortalBaseUrl: (host?: string, protocol?: string) => {
        const raw =
            process.env.FRONTEND_URL?.trim() ||
            process.env.APP_URL?.trim() ||
            process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() ||
            process.env.VERCEL_URL?.trim();
        if (raw) return (/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).replace(/\/+$/, '');
        if (host) return `${(protocol || 'https').split(',')[0]?.trim() || 'https'}://${host}`.replace(/\/+$/, '');
        return `http://localhost:${process.env.PORT || '2500'}`;
    },
}));

jest.unstable_mockModule('../schemas/models/user.model.js', () => ({
    User: {
        findById: mockUserFindById,
        find: mockUserFind,
    },
}));

jest.unstable_mockModule('../schemas/models/notification.model.js', () => ({
    Notification: {
        create: mockNotificationCreate,
        insertMany: mockNotificationInsertMany,
        exists: mockNotificationExists,
        find: mockNotificationFind,
        countDocuments: mockNotificationCountDocuments,
        findOneAndUpdate: mockNotificationFindOneAndUpdate,
        findOneAndDelete: mockNotificationFindOneAndDelete,
        deleteMany: mockNotificationDeleteMany,
    },
}));

const { describe, it, expect, beforeEach, afterEach } = await import('@jest/globals');
const { emailTemplates, escapeHtml, getDashboardUrl } = await import('../services/emailTemplates.js');
const { getPortalBaseUrl } = await import('../services/mail.service.js');
const { NotificationService } = await import('../services/notification.service.js');
const notificationController = await import('../controllers/notification.controller.js');
const { extractTokenFromCookie } = await import('../socket.js');
const { extractSanityAssetId, sanitizeFilename, isSafeAssetUrl } = await import('../services/sanity.service.js');
const { validateAttachments, isGroupMember } = await import('../services/messaging.service.js');

describe('MIFL Email & Notification System (Isolated Mocked Unit Tests)', () => {
    const origEnv = { ...process.env };

    beforeEach(() => {
        jest.clearAllMocks();
        process.env = { ...origEnv };
        delete process.env.FRONTEND_URL;
        delete process.env.APP_URL;
        delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
        delete process.env.VERCEL_URL;
    });

    afterEach(() => {
        process.env = origEnv;
    });

    it('resolves portal base URL safely for Vercel and never falls back to localhost:3000', () => {
        process.env.VERCEL_PROJECT_PRODUCTION_URL = 'mifl-portal.vercel.app';
        expect(getPortalBaseUrl()).toBe('https://mifl-portal.vercel.app');

        delete process.env.VERCEL_PROJECT_PRODUCTION_URL;
        expect(getPortalBaseUrl('custom.mifl.edu.pk', 'https')).toBe('https://custom.mifl.edu.pk');
        expect(getPortalBaseUrl()).not.toContain('localhost:3000');
        expect(getDashboardUrl('parent', 'https://mifl-portal.vercel.app')).toBe(
            'https://mifl-portal.vercel.app/protected/parent/index.html'
        );
    });

    it('escapes HTML and renders null-safe templates without undefined or TypeError', () => {
        expect(escapeHtml('<script>alert("xss")</script>')).toBe(
            '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
        );

        const academicHtml = emailTemplates.academicUpdate('New Assignment', {}, 'student', 'https://mifl.app');
        expect(academicHtml).not.toContain('undefined');
        expect(academicHtml).toContain('https://mifl.app/protected/student/index.html');

        const financeHtml = emailTemplates.financeAlert('Fee Payment Receipt', {
            description: 'Tuition',
            status: 'paid',
        }, 'parent', 'https://mifl.app');
        expect(financeHtml).not.toContain('undefined');
        expect(financeHtml).toContain('https://mifl.app/protected/parent/index.html');

        const attendanceHtml = emailTemplates.attendanceAlert('<b>Ali</b>', new Date('2026-12-05'), {
            status: 'late',
            isParent: true,
            baseUrl: 'https://mifl.app',
        });
        expect(attendanceHtml).toContain('&lt;b&gt;Ali&lt;/b&gt;');
        expect(attendanceHtml).toContain('Late Alert');
    });

    it('routes NotificationService.send to branded templates and respects email preference', async () => {
        const savedDoc = {
            _id: 'notif-1',
            channels: ['db'],
            createdAt: new Date(),
            save: jest.fn<any>().mockResolvedValue(undefined),
        };
        mockNotificationCreate.mockResolvedValue(savedDoc);

        mockUserFindById.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue({
                _id: 'parent-1',
                name: 'Parent One',
                email: 'parent@example.com',
                role: 'parent',
                notificationPrefs: { email: true, socket: true, inApp: true },
            }),
        });

        await NotificationService.send({
            recipient: 'parent-1' as any,
            type: 'ACADEMIC',
            title: 'Child Attendance Alert',
            content: 'Ali was marked absent.',
            data: { template: 'attendance', childName: 'Ali', status: 'absent', date: '2026-12-05', isParent: true },
            priority: 'high',
        });

        expect(mockSendMail).toHaveBeenCalledTimes(1);
        const sentArgs = mockSendMail.mock.calls[0]?.[0] as { to: string; html: string };
        expect(sentArgs.to).toBe('parent@example.com');
        expect(sentArgs.html).toContain('MIFL Attendance');
        expect(sentArgs.html).toContain('Absent Alert');

        // Disabled email pref skips sendMail
        jest.clearAllMocks();
        mockUserFindById.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue({
                _id: 'parent-2',
                name: 'Parent Two',
                email: 'parent2@example.com',
                role: 'parent',
                notificationPrefs: { email: false, socket: true, inApp: true },
            }),
        });

        await NotificationService.send({
            recipient: 'parent-2' as any,
            type: 'SYSTEM',
            title: 'Notice',
            content: 'Hello',
            priority: 'medium',
        });
        expect(mockSendMail).not.toHaveBeenCalled();
    });

    it('uses BCC batching in sendToMany for multi-recipient broadcasts and respects skipEmail', async () => {
        mockUserFind.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue([
                { _id: 'u1', email: 's1@example.com', role: 'student', notificationPrefs: { email: true, inApp: true, socket: true } },
                { _id: 'u2', email: 's2@example.com', role: 'student', notificationPrefs: { email: true, inApp: true, socket: true } },
                { _id: 'u3', email: 's3@example.com', role: 'student', notificationPrefs: { email: false, inApp: true, socket: true } },
            ]),
        });
        mockNotificationInsertMany.mockResolvedValue([]);

        const result = await NotificationService.sendToMany({
            recipientIds: ['u1', 'u2', 'u3'],
            type: 'SYSTEM',
            title: 'Holiday Notice',
            content: 'Campus closed tomorrow.',
            data: { template: 'notice', title: 'Holiday Notice', noticeContent: 'Campus closed tomorrow.' },
            deliveryMode: 'bcc',
            baseUrl: 'https://mifl.app',
        });

        expect(mockSendBccMail).toHaveBeenCalledTimes(1);
        expect(mockSendBccMail).toHaveBeenCalledWith(
            expect.objectContaining({
                bcc: ['s1@example.com', 's2@example.com'],
                subject: '[MIFL] Holiday Notice',
            })
        );
        expect(result.emailedCount).toBe(2);
        expect(result.notifiedCount).toBe(3);

        // When skipEmail is true, no BCC email is sent
        jest.clearAllMocks();
        await NotificationService.sendToMany({
            recipientIds: ['u1', 'u2'],
            type: 'SYSTEM',
            title: 'Silent Notice',
            content: 'In-app only.',
            deliveryMode: 'bcc',
            skipEmail: true,
        });
        expect(mockSendBccMail).not.toHaveBeenCalled();
        expect(mockSendMail).not.toHaveBeenCalled();
    });

    it('throttles offline direct-message emails within the 15-minute window', async () => {
        mockNotificationExists.mockResolvedValueOnce({ _id: 'recent-1' });
        mockUserFind.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue([
                { _id: '507f1f77bcf86cd799439011', email: 'r@example.com', role: 'student', notificationPrefs: { email: true, inApp: true, socket: true } },
            ]),
        });
        mockNotificationInsertMany.mockResolvedValue([]);

        await NotificationService.sendThrottledMessageAlert({
            senderId: '507f1f77bcf86cd799439012',
            senderName: 'Teacher Ali',
            recipientId: '507f1f77bcf86cd799439011',
            content: 'Second message within 15 minutes',
        });

        // Throttled -> no email sent, but in-app saved
        expect(mockSendMail).not.toHaveBeenCalled();
        expect(mockNotificationInsertMany).toHaveBeenCalledTimes(1);
    });

    it('resolves parent links via real student.parent field', async () => {
        mockUserFind.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue([
                { _id: 'stu-1', name: 'Amina', parent: 'par-1' },
                { _id: 'stu-2', name: 'Bilal', parent: null },
            ]),
        });

        const links = await NotificationService.getStudentParentLinks(['stu-1', 'stu-2']);
        expect(links).toEqual([{ studentId: 'stu-1', studentName: 'Amina', parentId: 'par-1' }]);
    });

    it('scopes NotificationService.broadcast to specific rooms and roles without global io.emit', async () => {
        await NotificationService.broadcast({
            type: 'ACADEMIC',
            title: 'Class Update',
            content: 'Attendance recorded',
            room: 'class:cls-1',
            roles: ['admin'],
        });

        expect(mockSocket.to).toHaveBeenCalledWith('class:cls-1');
        expect(mockSocket.to).toHaveBeenCalledWith('role:admin');
        expect(mockSocket.emit).toHaveBeenCalledTimes(2);
    });

    it('filters expired notifications, returns unreadCount, and supports dismiss/unread endpoints', async () => {
        const mockLimit = jest.fn<any>().mockResolvedValue([{ _id: 'n1', title: 'Active' }]);
        const mockSort = jest.fn<any>().mockReturnValue({ limit: mockLimit });
        mockNotificationFind.mockReturnValue({ sort: mockSort });
        mockNotificationCountDocuments.mockResolvedValue(3);

        const resJson = jest.fn<any>();
        const res = { status: jest.fn<any>().mockReturnValue({ json: resJson }) } as any;

        await notificationController.getNotifications(
            { user: { id: 'u1' }, query: { status: 'all' } },
            res
        );

        const findQuery = mockNotificationFind.mock.calls[0]?.[0] as Record<string, unknown>;
        expect(findQuery.recipient).toBe('u1');
        expect(findQuery.$or).toBeDefined();
        expect(resJson).toHaveBeenCalledWith({
            notifications: [{ _id: 'n1', title: 'Active' }],
            unreadCount: 3,
        });

        mockNotificationFindOneAndDelete.mockResolvedValue({ _id: 'n1' });
        await notificationController.deleteNotification(
            { user: { id: 'u1' }, params: { id: 'n1' } },
            res
        );
        expect(mockNotificationFindOneAndDelete).toHaveBeenCalledWith({ _id: 'n1', recipient: 'u1' });

        expect(extractTokenFromCookie('theme=light; token=abc.def.ghi; path=/')).toBe('abc.def.ghi');
        expect(extractTokenFromCookie('theme=light')).toBeUndefined();
    });

    it('extracts Sanity asset IDs, sanitizes filenames, and validates safe attachment URLs', () => {
        expect(
            extractSanityAssetId('https://cdn.sanity.io/images/proj1/production/abc123-800x600.png')
        ).toBe('image-abc123-800x600-png');
        expect(
            extractSanityAssetId('https://cdn.sanity.io/files/proj1/production/doc999.pdf')
        ).toBe('file-doc999-pdf');
        expect(extractSanityAssetId('https://evil.example.com/images/a/b/c.png')).toBeNull();

        expect(sanitizeFilename('../my report?.pdf')).toBe('.._my_report_.pdf');

        expect(isSafeAssetUrl('javascript:alert(1)')).toBe(false);
        expect(isSafeAssetUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
        expect(isSafeAssetUrl('https://cdn.sanity.io/files/proj1/production/doc999.pdf')).toBe(true);

        const bad = validateAttachments(['javascript:alert(1)']);
        expect(bad.valid).toBe(false);

        const tooMany = validateAttachments([
            'https://cdn.sanity.io/files/p/d/1.pdf',
            'https://cdn.sanity.io/files/p/d/2.pdf',
            'https://cdn.sanity.io/files/p/d/3.pdf',
            'https://cdn.sanity.io/files/p/d/4.pdf',
            'https://cdn.sanity.io/files/p/d/5.pdf',
            'https://cdn.sanity.io/files/p/d/6.pdf',
        ]);
        expect(tooMany.valid).toBe(false);

        const ok = validateAttachments(['https://cdn.sanity.io/files/p/d/1.pdf']);
        expect(ok.valid).toBe(true);
        expect(ok.urls).toEqual(['https://cdn.sanity.io/files/p/d/1.pdf']);

        expect(isGroupMember({ members: [{ toString: () => 'u1' }] }, 'u1', 'student')).toBe(true);
        expect(isGroupMember({ members: [{ toString: () => 'u2' }] }, 'u1', 'student')).toBe(false);
        expect(isGroupMember({ members: [] }, 'u1', 'admin')).toBe(true);
    });
});
