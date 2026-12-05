import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { Message } from './schemas/models/message.model.js';
import { User } from './schemas/models/user.model.js';
import { Class } from './schemas/models/class.model.js';
import { ChatGroup } from './schemas/models/chatGroup.model.js';
import { NotificationService } from './services/notification.service.js';
import { canDirectMessage, validateAttachments } from './services/messaging.service.js';
import { getJwtSecret } from './middlewares/auth.js';
import chalk from 'chalk';

let io: Server;

interface SocketAuthUser {
    id: string;
    role: string;
}

export function extractTokenFromCookie(cookieHeader?: string): string | undefined {
    if (!cookieHeader) return undefined;
    for (const part of cookieHeader.split(';')) {
        const idx = part.indexOf('=');
        if (idx === -1) continue;
        const key = part.slice(0, idx).trim();
        if (key === 'token') {
            return decodeURIComponent(part.slice(idx + 1).trim());
        }
    }
    return undefined;
}

export const getIO = () => {
    if (!io) {
        throw new Error('Socket.io not initialized');
    }
    return io;
};

export const setupSocket = (httpServer: any) => {
    io = new Server(httpServer, {
        cors: {
            origin: true,
            credentials: true,
            methods: ['GET', 'POST'],
        },
    });

    // Authenticate every Socket.IO connection via JWT cookie / auth token / Bearer header AND live DB status/role
    io.use(async (socket, next) => {
        try {
            const cookieToken = extractTokenFromCookie(socket.handshake.headers.cookie);
            const authToken = typeof socket.handshake.auth?.token === 'string'
                ? socket.handshake.auth.token
                : undefined;
            const bearerHeader = socket.handshake.headers.authorization;
            const bearerToken = typeof bearerHeader === 'string' && bearerHeader.startsWith('Bearer ')
                ? bearerHeader.slice(7).trim()
                : undefined;

            const token = cookieToken || authToken || bearerToken;
            if (!token) {
                return next(new Error('Authentication required'));
            }

            const decoded = jwt.verify(token, getJwtSecret()) as { id?: string; role?: string };
            if (!decoded?.id) {
                return next(new Error('Invalid authentication token'));
            }

            const liveUser = await User.findById(decoded.id).select('role status');
            if (!liveUser || liveUser.status !== 'active') {
                return next(new Error('Account inactive or revoked'));
            }

            socket.data.user = {
                id: String(decoded.id),
                role: String(liveUser.role),
            } satisfies SocketAuthUser;
            return next();
        } catch {
            return next(new Error('Invalid or expired token'));
        }
    });

    io.on('connection', (socket) => {
        const authUser = socket.data.user as SocketAuthUser;
        const authUserId = authUser.id;
        const authRole = authUser.role;

        // Automatically bind socket to verified personal & role rooms
        socket.join(authUserId);
        socket.join(`role:${authRole}`);
        console.log(chalk.cyan(`[Socket] Authenticated user connected: ${authUserId} [${authRole}] (${socket.id})`));

        // Personal room join: only allow joining own verified userId
        socket.on('join', (userId) => {
            if (String(userId) !== authUserId) {
                console.warn(chalk.yellow(`[Socket] Denied unauthorized personal room join by ${authUserId} for ${userId}`));
                return;
            }
            socket.join(authUserId);
        });

        // Role room join: only allow joining own verified role
        socket.on('joinRole', (role) => {
            if (String(role) !== authRole) {
                console.warn(chalk.yellow(`[Socket] Denied unauthorized role room join by ${authUserId} [${authRole}] for role:${role}`));
                return;
            }
            socket.join(`role:${authRole}`);
        });

        // Class room join: verify membership/teaching assignment or admin role
        socket.on('joinClass', async (classId) => {
            try {
                if (!classId) return;
                if (authRole === 'admin') {
                    socket.join(`class:${classId}`);
                    return;
                }
                const [isClassMember, studentMatch] = await Promise.all([
                    Class.exists({
                        _id: classId,
                        $or: [
                            { classTeacher: authUserId },
                            { students: authUserId },
                            { 'batches.students': authUserId },
                        ],
                    }),
                    User.exists({ _id: authUserId, currentClass: classId }),
                ]);

                if (!isClassMember && !studentMatch) {
                    console.warn(chalk.yellow(`[Socket] Denied unauthorized class room join by ${authUserId} for class:${classId}`));
                    return;
                }
                socket.join(`class:${classId}`);
            } catch (err) {
                console.error(chalk.red('[Socket] joinClass authorization error:'), err);
            }
        });

        // Group room join: verify ChatGroup membership or admin role
        socket.on('joinGroup', async (groupId) => {
            try {
                if (!groupId) return;
                if (authRole === 'admin') {
                    socket.join(`group:${groupId}`);
                    return;
                }
                const isMember = await ChatGroup.exists({ _id: groupId, members: authUserId });
                if (!isMember) {
                    console.warn(chalk.yellow(`[Socket] Denied unauthorized group room join by ${authUserId} for group:${groupId}`));
                    return;
                }
                socket.join(`group:${groupId}`);
            } catch (err) {
                console.error(chalk.red('[Socket] joinGroup authorization error:'), err);
            }
        });

        // Handle sending a message (always enforce authenticated sender, DM/group authorization, and safe attachments)
        socket.on('sendMessage', async (data) => {
            const { receiver, groupId, content, attachments } = data || {};
            const trimmedContent = typeof content === 'string' ? content.trim() : '';
            const validated = validateAttachments(attachments);
            if (!validated.valid) {
                console.warn(chalk.yellow(`[Socket] Blocked unsafe attachments from ${authUserId}: ${validated.error}`));
                return;
            }
            if (!trimmedContent && validated.urls.length === 0) return;

            try {
                if (groupId) {
                    if (authRole !== 'admin') {
                        const isMember = await ChatGroup.exists({ _id: groupId, members: authUserId });
                        if (!isMember) {
                            console.warn(chalk.yellow(`[Socket] Denied unauthorized group message by ${authUserId} to group:${groupId}`));
                            return;
                        }
                    }
                } else if (receiver) {
                    const allowed = await canDirectMessage(authUserId, authRole, String(receiver));
                    if (!allowed) {
                        console.warn(chalk.yellow(`[Socket] Denied unauthorized DM by ${authUserId} to ${receiver}`));
                        return;
                    }
                } else {
                    return;
                }

                const created = await Message.create({
                    sender: authUserId,
                    receiver: groupId ? undefined : (receiver || undefined),
                    group: groupId || undefined,
                    content: trimmedContent || 'Shared an attachment',
                    attachments: validated.urls,
                });

                const newMessage = await Message.findById(created._id).populate('sender', 'name profilePicture role');
                const outbound = newMessage || created;

                if (groupId) {
                    io.to(`group:${groupId}`).emit('receiveMessage', outbound);
                } else if (receiver) {
                    io.to(String(receiver)).emit('receiveMessage', outbound);
                    io.to(authUserId).emit('messageSent', outbound);

                    const isOnline = (io.sockets.adapter.rooms.get(String(receiver))?.size ?? 0) > 0;
                    if (!isOnline) {
                        const senderName = (newMessage?.sender as any)?.name || 'Someone';
                        await NotificationService.sendThrottledMessageAlert({
                            senderId: authUserId,
                            senderName,
                            recipientId: String(receiver),
                            content: trimmedContent || 'Shared an attachment',
                        });
                    }
                }
            } catch (error) {
                console.error(chalk.red('[Socket] Error saving message:'), error);
            }
        });

        // Typing Indicators (bound to authenticated userId AND verified group/DM authorization)
        socket.on('typing', async (data) => {
            try {
                const { receiverId, groupId, userName } = data || {};
                const payload = { userId: authUserId, userName, groupId };
                if (groupId) {
                    const hasAccess = authRole === 'admin' || Boolean(await ChatGroup.exists({ _id: groupId, members: authUserId }));
                    if (!hasAccess) return;
                    socket.to(`group:${groupId}`).emit('userTyping', payload);
                } else if (receiverId) {
                    const allowed = await canDirectMessage(authUserId, authRole, String(receiverId));
                    if (!allowed) return;
                    socket.to(String(receiverId)).emit('userTyping', payload);
                }
            } catch (err) {
                console.error(chalk.red('[Socket] typing authorization error:'), err);
            }
        });

        socket.on('stopTyping', async (data) => {
            try {
                const { receiverId, groupId } = data || {};
                const payload = { userId: authUserId, groupId };
                if (groupId) {
                    const hasAccess = authRole === 'admin' || Boolean(await ChatGroup.exists({ _id: groupId, members: authUserId }));
                    if (!hasAccess) return;
                    socket.to(`group:${groupId}`).emit('userStoppedTyping', payload);
                } else if (receiverId) {
                    const allowed = await canDirectMessage(authUserId, authRole, String(receiverId));
                    if (!allowed) return;
                    socket.to(String(receiverId)).emit('userStoppedTyping', payload);
                }
            } catch (err) {
                console.error(chalk.red('[Socket] stopTyping authorization error:'), err);
            }
        });

        // Read Receipts (always enforce authenticated reader AND group membership / receiver ownership)
        socket.on('messagesRead', async (data) => {
            const { messageIds, groupId } = data || {};
            if (!messageIds || !Array.isArray(messageIds) || messageIds.length === 0) return;

            try {
                if (groupId) {
                    if (authRole !== 'admin') {
                        const isMember = await ChatGroup.exists({ _id: groupId, members: authUserId });
                        if (!isMember) {
                            console.warn(chalk.yellow(`[Socket] Denied unauthorized group read receipt by ${authUserId} for group:${groupId}`));
                            return;
                        }
                    }
                    await Message.updateMany(
                        { _id: { $in: messageIds }, group: groupId, readBy: { $ne: authUserId } },
                        { $addToSet: { readBy: authUserId } }
                    );
                    io.to(`group:${groupId}`).emit('readReceipt', { messageIds, readBy: authUserId, groupId });
                } else {
                    const ownedMessages = await Message.find(
                        { _id: { $in: messageIds }, receiver: authUserId }
                    ).select('_id sender');
                    if (ownedMessages.length === 0) return;

                    const ownedIds = ownedMessages.map((m) => m._id);
                    await Message.updateMany(
                        { _id: { $in: ownedIds }, receiver: authUserId, isRead: false },
                        { $set: { isRead: true } }
                    );

                    const senderIds = new Set(
                        ownedMessages.map((m) => (m.sender ? m.sender.toString() : '')).filter(Boolean)
                    );
                    for (const senderId of senderIds) {
                        io.to(senderId).emit('readReceipt', { messageIds: ownedIds, readBy: authUserId });
                    }
                }
            } catch (error) {
                console.error(chalk.red('[Socket] Error updating read receipts:'), error);
            }
        });

        socket.on('disconnect', () => {
            console.log(chalk.cyan(`[Socket] User disconnected: ${authUserId} (${socket.id})`));
        });
    });

    return io;
};
