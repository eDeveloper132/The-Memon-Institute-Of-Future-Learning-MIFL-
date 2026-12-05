import { Notification } from '../schemas/models/notification.model.js';
import { User } from '../schemas/models/user.model.js';
import { mailService } from './mail.service.js';
import { emailTemplates } from './emailTemplates.js';
import { getIO } from '../socket.js';
import type {
    INotification,
    NotificationChannel,
    NotificationPriority,
    NotificationType,
} from '../schemas/types/notification.type.js';
import mongoose from 'mongoose';
import chalk from 'chalk';

const INDIVIDUAL_EMAIL_CONCURRENCY = 5;
const MESSAGE_EMAIL_THROTTLE_MS = 15 * 60 * 1000; // 15 minutes per sender->recipient pair

interface RecipientUser {
    _id: mongoose.Types.ObjectId | string;
    email?: string;
    name?: string;
    role?: string;
    notificationPrefs?: {
        email?: boolean;
        socket?: boolean;
        inApp?: boolean;
    };
}

export interface BulkNotificationOptions {
    recipientIds: Array<string | mongoose.Types.ObjectId>;
    type: NotificationType;
    title: string;
    content: string;
    data?: Record<string, unknown>;
    priority?: NotificationPriority;
    deliveryMode?: 'bcc' | 'individual';
    skipEmail?: boolean;
    baseUrl?: string;
}

function renderEmailHtml(params: {
    type?: NotificationType | string;
    title: string;
    content: string;
    priority?: NotificationPriority | string;
    data?: Record<string, unknown>;
    role?: string;
    userName?: string;
    baseUrl?: string;
}): string {
    const { type, title, content, priority, data = {}, role, baseUrl } = params;
    const templateKey = typeof data.template === 'string' ? data.template : undefined;
    const resolvedBaseUrl = baseUrl || (typeof data.baseUrl === 'string' ? data.baseUrl : undefined);

    if (templateKey === 'attendance') {
        const attendanceOpts: { status?: string; courseOrClass?: string; remarks?: string; isParent?: boolean; baseUrl?: string } = {
            status: String(data.status || 'absent'),
            isParent: data.isParent !== undefined ? Boolean(data.isParent) : role === 'parent',
        };
        if (data.courseOrClass) attendanceOpts.courseOrClass = String(data.courseOrClass);
        if (data.remarks) attendanceOpts.remarks = String(data.remarks);
        if (resolvedBaseUrl) attendanceOpts.baseUrl = resolvedBaseUrl;

        return emailTemplates.attendanceAlert(
            String(data.childName || data.studentName || params.userName || 'Student'),
            (data.date as string | Date) || new Date(),
            attendanceOpts
        );
    }

    if (templateKey === 'grade') {
        const gradePayload: {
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
        } = {
            title: String(data.title || title),
            isParent: data.isParent !== undefined ? Boolean(data.isParent) : role === 'parent',
        };
        if (data.category !== undefined) gradePayload.category = String(data.category);
        if (data.score !== undefined) gradePayload.score = data.score as number | string;
        if (data.maxScore !== undefined) gradePayload.maxScore = data.maxScore as number | string;
        if (data.grade !== undefined) gradePayload.grade = String(data.grade);
        if (data.percentage !== undefined) gradePayload.percentage = data.percentage as number | string;
        if (data.feedback !== undefined) gradePayload.feedback = String(data.feedback);
        if (data.studentName !== undefined) gradePayload.studentName = String(data.studentName);
        if (data.course !== undefined) gradePayload.course = String(data.course);

        return emailTemplates.gradeUpdate(gradePayload, role, resolvedBaseUrl);
    }

    if (templateKey === 'notice') {
        const noticePayload: {
            title: string;
            content: string;
            category?: string;
            priority?: string;
            authorName?: string;
            audience?: string;
        } = {
            title: String(data.title || title),
            content: String(data.noticeContent || content),
        };
        if (data.category !== undefined) noticePayload.category = String(data.category);
        if (data.priority !== undefined) noticePayload.priority = String(data.priority);
        else if (priority !== undefined) noticePayload.priority = String(priority);
        if (data.authorName !== undefined) noticePayload.authorName = String(data.authorName);
        if (data.audience !== undefined) noticePayload.audience = String(data.audience);

        return emailTemplates.noticeAlert(noticePayload, role, resolvedBaseUrl);
    }

    if (templateKey === 'account') {
        const accountPayload: {
            role?: { from?: string; to: string };
            status?: { from?: string; to: string };
            summary?: string;
            details?: string;
        } = {
            summary: title,
            details: content,
        };
        if (data.newRole) {
            accountPayload.role = data.oldRole
                ? { from: String(data.oldRole), to: String(data.newRole) }
                : { to: String(data.newRole) };
        }
        if (data.newStatus) {
            accountPayload.status = data.oldStatus
                ? { from: String(data.oldStatus), to: String(data.newStatus) }
                : { to: String(data.newStatus) };
        }

        return emailTemplates.accountUpdated(
            params.userName || 'User',
            accountPayload,
            role,
            resolvedBaseUrl
        );
    }

    if (templateKey === 'enrollment' || type === 'ENROLLMENT') {
        const enrollmentPayload: {
            status: string;
            targetName: string;
            targetType?: string;
            applicantName?: string;
            remarks?: string;
            isAdminAlert?: boolean;
            isParent?: boolean;
            isTeacher?: boolean;
        } = {
            status: String(data.status || title),
            targetName: String(data.targetName || content),
            isAdminAlert: Boolean(data.isAdminAlert || role === 'admin'),
            isParent: Boolean(data.isParent || role === 'parent'),
            isTeacher: Boolean(data.isTeacher || role === 'teacher'),
        };
        if (data.targetType !== undefined) enrollmentPayload.targetType = String(data.targetType);
        if (data.applicantName !== undefined) enrollmentPayload.applicantName = String(data.applicantName);
        if (data.remarks !== undefined) enrollmentPayload.remarks = String(data.remarks);
        else if (content) enrollmentPayload.remarks = content;

        return emailTemplates.enrollmentUpdate(enrollmentPayload, role, resolvedBaseUrl);
    }

    if (type === 'ACADEMIC') {
        const academicData: {
            title?: string;
            course?: string;
            className?: string;
            batch?: string;
            dueDate?: string | Date;
            examDate?: string | Date;
            description?: string;
            studentName?: string;
            maxPoints?: number;
        } = {
            title: String(data.title || title),
            description: String(data.description || content),
        };
        if (data.course !== undefined) academicData.course = String(data.course);
        if (data.className !== undefined) academicData.className = String(data.className);
        if (data.batch !== undefined) academicData.batch = String(data.batch);
        if (data.dueDate !== undefined) academicData.dueDate = data.dueDate as string | Date;
        if (data.examDate !== undefined) academicData.examDate = data.examDate as string | Date;
        if (data.studentName !== undefined) academicData.studentName = String(data.studentName);
        if (typeof data.maxPoints === 'number') academicData.maxPoints = data.maxPoints;

        return emailTemplates.academicUpdate(title, academicData, role, resolvedBaseUrl);
    }

    if (type === 'FEE') {
        const financeData: {
            description?: string;
            amount?: number | string;
            dueDate?: string | Date;
            status?: string;
            paidDate?: string | Date;
            paymentMethod?: string;
            transactionId?: string;
            studentName?: string;
            remarks?: string;
            isParent?: boolean;
        } = {
            description: String(data.description || content),
            isParent: data.isParent !== undefined ? Boolean(data.isParent) : role === 'parent',
        };
        if (data.amount !== undefined) financeData.amount = data.amount as number | string;
        if (data.dueDate !== undefined) financeData.dueDate = data.dueDate as string | Date;
        if (data.status !== undefined) financeData.status = String(data.status);
        if (data.paidDate !== undefined) financeData.paidDate = data.paidDate as string | Date;
        if (data.paymentMethod !== undefined) financeData.paymentMethod = String(data.paymentMethod);
        if (data.transactionId !== undefined) financeData.transactionId = String(data.transactionId);
        if (data.studentName !== undefined) financeData.studentName = String(data.studentName);
        if (data.remarks !== undefined) financeData.remarks = String(data.remarks);

        return emailTemplates.financeAlert(title, financeData, role, resolvedBaseUrl);
    }

    if (type === 'MESSAGE') {
        return emailTemplates.offlineMessage(
            String(data.senderName || 'Someone'),
            String(data.preview || content),
            resolvedBaseUrl
        );
    }

    if (type === 'SYSTEM' && (priority === 'urgent' || role === 'admin')) {
        return emailTemplates.adminAlert(title, content, resolvedBaseUrl);
    }

    return emailTemplates.generalNotification(title, content, role, resolvedBaseUrl);
}

async function runWithConcurrency<T>(items: T[], limit: number, worker: (item: T) => Promise<void>): Promise<void> {
    for (let i = 0; i < items.length; i += limit) {
        const chunk = items.slice(i, i + limit);
        await Promise.allSettled(chunk.map((item) => worker(item)));
    }
}

export class NotificationService {
    /**
     * Send a notification to a single recipient through their preferred channels
     */
    static async send(data: Partial<INotification>): Promise<INotification> {
        const { recipient, type, title, content, data: extraData, priority } = data;

        if (!recipient) {
            throw new Error('Recipient is required for notification');
        }

        // 1. Fetch recipient and their preferences
        const user = (await User.findById(recipient).select('notificationPrefs email name role')) as RecipientUser | null;
        if (!user) {
            throw new Error('Recipient user not found');
        }

        const prefs = {
            email: user.notificationPrefs?.email ?? true,
            socket: user.notificationPrefs?.socket ?? true,
            inApp: user.notificationPrefs?.inApp ?? true,
        };
        const channelsUsed: NotificationChannel[] = [];

        // 2. Save to Database (In-App) if preferred
        let notification: INotification | null = null;
        if (prefs.inApp) {
            if (!type || !title || !content) {
                throw new Error('Type, title, and content are required for persistent notifications');
            }
            const createPayload: Record<string, unknown> = {
                recipient,
                type,
                title,
                content,
                priority: priority || 'medium',
                channels: ['db'],
            };
            if (extraData !== undefined) createPayload.data = extraData;

            notification = (await Notification.create(createPayload)) as unknown as INotification;
            channelsUsed.push('db');
        }

        // 3. Emit via Socket.io if preferred
        if (prefs.socket) {
            try {
                const io = getIO();
                io.to(recipient.toString()).emit('notification', {
                    _id: notification?._id,
                    type,
                    title,
                    content,
                    data: extraData,
                    priority,
                    createdAt: notification?.createdAt || new Date(),
                });
                channelsUsed.push('socket');
            } catch (error) {
                console.error(chalk.red('[Notification Service] Socket emission failed:'), error);
            }
        }

        // 4. Send Email if preferred
        if (prefs.email && user.email) {
            try {
                const safeTitle = title || 'MIFL Notification';
                const safeContent = content || '';
                const renderArgs: {
                    type?: NotificationType | string;
                    title: string;
                    content: string;
                    priority?: NotificationPriority | string;
                    data?: Record<string, unknown>;
                    role?: string;
                    userName?: string;
                } = {
                    title: safeTitle,
                    content: safeContent,
                };
                if (type !== undefined) renderArgs.type = type;
                if (priority !== undefined) renderArgs.priority = priority;
                if (extraData !== undefined) renderArgs.data = extraData as Record<string, unknown>;
                if (user.role !== undefined) renderArgs.role = user.role;
                if (user.name !== undefined) renderArgs.userName = user.name;

                const html = renderEmailHtml(renderArgs);

                await mailService.sendMail({
                    to: user.email,
                    subject: `[MIFL] ${safeTitle}`,
                    html,
                });
                channelsUsed.push('email');
            } catch (error) {
                console.error(chalk.red('[Notification Service] Email delivery failed:'), error);
            }
        }

        // Update notification with channels used if it was created
        if (notification) {
            notification.channels = channelsUsed;
            await notification.save();
        }

        return (notification || {
            recipient,
            type,
            title,
            content,
            data: extraData,
            priority,
            channels: channelsUsed,
            createdAt: new Date(),
        }) as INotification;
    }

    /**
     * Vercel-safe bulk notification dispatch (single DB fetch, bulk insert, pooled BCC or bounded individual emails).
     * Always awaited safely before sending HTTP response; never throws to break the caller.
     */
    static async sendToMany(options: BulkNotificationOptions): Promise<{
        notifiedCount: number;
        emailedCount: number;
    }> {
        const uniqueIds = Array.from(
            new Set(options.recipientIds.map((id) => id?.toString()).filter((id): id is string => Boolean(id)))
        );

        if (uniqueIds.length === 0) {
            return { notifiedCount: 0, emailedCount: 0 };
        }

        try {
            const users = (await User.find({ _id: { $in: uniqueIds } })
                .select('_id email name role notificationPrefs')) as unknown as RecipientUser[];

            if (users.length === 0) {
                return { notifiedCount: 0, emailedCount: 0 };
            }

            const priority = options.priority || 'medium';
            const deliveryMode = options.deliveryMode || 'bcc';
            const emailUsers = options.skipEmail
                ? []
                : users.filter((u) => (u.notificationPrefs?.email ?? true) && Boolean(u.email));

            let emailedSet = new Set<string>();

            // 1. Deliver Emails (BCC batch for identical broadcasts, bounded parallel for individual)
            if (emailUsers.length > 0) {
                if (deliveryMode === 'bcc' && emailUsers.length > 1) {
                    try {
                        const firstRole = emailUsers.every((u) => u.role === emailUsers[0]?.role)
                            ? emailUsers[0]?.role
                            : undefined;
                        const renderArgs: {
                            type: NotificationType;
                            title: string;
                            content: string;
                            priority: NotificationPriority;
                            data?: Record<string, unknown>;
                            role?: string;
                            baseUrl?: string;
                        } = {
                            type: options.type,
                            title: options.title,
                            content: options.content,
                            priority,
                        };
                        if (options.data !== undefined) renderArgs.data = options.data;
                        if (firstRole !== undefined) renderArgs.role = firstRole;
                        if (options.baseUrl !== undefined) renderArgs.baseUrl = options.baseUrl;

                        const html = renderEmailHtml(renderArgs);
                        await mailService.sendBccMail({
                            bcc: emailUsers.map((u) => u.email!).filter(Boolean),
                            subject: `[MIFL] ${options.title}`,
                            html,
                        });
                        emailedSet = new Set(emailUsers.map((u) => u._id.toString()));
                    } catch (err) {
                        console.error(chalk.red('[Notification Service] Bulk BCC email delivery failed:'), err);
                    }
                } else {
                    await runWithConcurrency(emailUsers, INDIVIDUAL_EMAIL_CONCURRENCY, async (user) => {
                        try {
                            const renderArgs: {
                                type: NotificationType;
                                title: string;
                                content: string;
                                priority: NotificationPriority;
                                data?: Record<string, unknown>;
                                role?: string;
                                userName?: string;
                                baseUrl?: string;
                            } = {
                                type: options.type,
                                title: options.title,
                                content: options.content,
                                priority,
                            };
                            if (options.data !== undefined) renderArgs.data = options.data;
                            if (user.role !== undefined) renderArgs.role = user.role;
                            if (user.name !== undefined) renderArgs.userName = user.name;
                            if (options.baseUrl !== undefined) renderArgs.baseUrl = options.baseUrl;

                            const html = renderEmailHtml(renderArgs);
                            await mailService.sendMail({
                                to: user.email!,
                                subject: `[MIFL] ${options.title}`,
                                html,
                            });
                            emailedSet.add(user._id.toString());
                        } catch (err) {
                            console.error(chalk.red(`[Notification Service] Email failed for ${user.email}:`), err);
                        }
                    });
                }
            }

            // 2. Bulk persist In-App Notifications
            const dbDocs = users
                .filter((u) => u.notificationPrefs?.inApp ?? true)
                .map((u) => {
                    const channels: NotificationChannel[] = ['db'];
                    if (emailedSet.has(u._id.toString())) channels.push('email');
                    const doc: Record<string, unknown> = {
                        recipient: u._id,
                        type: options.type,
                        title: options.title,
                        content: options.content,
                        priority,
                        channels,
                    };
                    if (options.data !== undefined) doc.data = options.data;
                    return doc;
                });

            if (dbDocs.length > 0) {
                await Notification.insertMany(dbDocs, { ordered: false });
            }

            // 3. Best-effort Socket.io emit
            try {
                const io = getIO();
                for (const u of users) {
                    if (u.notificationPrefs?.socket ?? true) {
                        io.to(u._id.toString()).emit('notification', {
                            type: options.type,
                            title: options.title,
                            content: options.content,
                            data: options.data,
                            priority,
                            createdAt: new Date(),
                        });
                    }
                }
            } catch {
                // Socket may be unavailable in serverless / unit test environments
            }

            return {
                notifiedCount: dbDocs.length,
                emailedCount: emailedSet.size,
            };
        } catch (error) {
            console.error(chalk.red('[Notification Service] sendToMany error:'), error);
            return { notifiedCount: 0, emailedCount: 0 };
        }
    }

    /**
     * Notify all active Admin accounts (DB + Email + Socket)
     */
    static async notifyAdmins(params: {
        type?: NotificationType;
        title: string;
        content: string;
        data?: Record<string, unknown>;
        priority?: NotificationPriority;
        baseUrl?: string;
    }): Promise<void> {
        try {
            const admins = await User.find({ role: 'admin', status: { $ne: 'suspended' } }).select('_id');
            if (admins.length === 0) return;

            const bulkArgs: BulkNotificationOptions = {
                recipientIds: admins.map((a) => a._id as mongoose.Types.ObjectId),
                type: params.type || 'SYSTEM',
                title: params.title,
                content: params.content,
                priority: params.priority || 'high',
                deliveryMode: 'individual',
            };
            if (params.data !== undefined) bulkArgs.data = params.data;
            if (params.baseUrl !== undefined) bulkArgs.baseUrl = params.baseUrl;

            await NotificationService.sendToMany(bulkArgs);
        } catch (error) {
            console.error(chalk.red('[Notification Service] notifyAdmins error:'), error);
        }
    }

    /**
     * Resolve linked parent records for one or more student IDs using the real User.parent field.
     */
    static async getStudentParentLinks(
        studentIds: Array<string | mongoose.Types.ObjectId>
    ): Promise<Array<{ studentId: string; studentName: string; parentId: string }>> {
        const uniqueIds = Array.from(new Set(studentIds.map((id) => id.toString())));
        if (uniqueIds.length === 0) return [];

        const students = await User.find({
            _id: { $in: uniqueIds },
            parent: { $exists: true, $ne: null },
        }).select('_id name parent');

        return students
            .filter((s) => Boolean(s.parent))
            .map((s) => ({
                studentId: String(s._id),
                studentName: s.name || 'Your Child',
                parentId: String(s.parent),
            }));
    }

    /**
     * Send an offline direct-message notification with a 15-minute throttle per (sender -> recipient) pair.
     * Prevents Gmail quota exhaustion on Vercel where Socket.IO online presence is not persistent.
     */
    static async sendThrottledMessageAlert(params: {
        senderId: string;
        senderName: string;
        recipientId: string;
        content: string;
        baseUrl?: string;
    }): Promise<void> {
        try {
            const since = new Date(Date.now() - MESSAGE_EMAIL_THROTTLE_MS);
            const recentlyEmailed = await Notification.exists({
                recipient: params.recipientId,
                type: 'MESSAGE',
                'data.senderId': params.senderId,
                channels: 'email',
                createdAt: { $gte: since },
            });

            const preview = params.content.length > 120
                ? `${params.content.substring(0, 120)}...`
                : params.content;

            const payloadData: Record<string, unknown> = {
                senderId: params.senderId,
                senderName: params.senderName,
                preview,
            };
            if (params.baseUrl) payloadData.baseUrl = params.baseUrl;

            if (recentlyEmailed) {
                // Already emailed recently for this conversation: persist in-app only
                await NotificationService.sendToMany({
                    recipientIds: [params.recipientId],
                    type: 'MESSAGE',
                    title: `New Message from ${params.senderName}`,
                    content: preview,
                    data: payloadData,
                    priority: 'low',
                    skipEmail: true,
                });
                return;
            }

            await NotificationService.send({
                recipient: new mongoose.Types.ObjectId(params.recipientId) as unknown as mongoose.Types.ObjectId,
                type: 'MESSAGE',
                title: `New Message from ${params.senderName}`,
                content: preview,
                data: payloadData,
                priority: 'medium',
            });
        } catch (error) {
            console.error(chalk.red('[Notification Service] sendThrottledMessageAlert error:'), error);
        }
    }

    /**
     * Broadcast a real-time notification via Socket.io, optionally scoped to specific rooms or roles.
     */
    static async broadcast(data: {
        type: string;
        title: string;
        content: string;
        data?: unknown;
        room?: string;
        rooms?: string[];
        roles?: string[];
    }): Promise<void> {
        try {
            const io = getIO();
            const payload = {
                type: data.type,
                title: data.title,
                content: data.content,
                data: data.data,
                createdAt: new Date(),
            };

            const targetRooms = new Set<string>();
            if (data.room) targetRooms.add(data.room);
            data.rooms?.forEach((r) => { if (r) targetRooms.add(r); });
            data.roles?.forEach((role) => { if (role) targetRooms.add(`role:${role}`); });

            if (targetRooms.size > 0) {
                for (const target of targetRooms) {
                    io.to(target).emit('notification', payload);
                }
                console.log(chalk.blue(`[Notification Service] Scoped broadcast (${Array.from(targetRooms).join(', ')}): ${data.title}`));
            } else {
                io.emit('notification', payload);
                console.log(chalk.blue(`[Notification Service] Broadcasted: ${data.title}`));
            }
        } catch (error) {
            console.error(chalk.red('[Notification Service] Broadcast failed:'), error);
        }
    }
}
