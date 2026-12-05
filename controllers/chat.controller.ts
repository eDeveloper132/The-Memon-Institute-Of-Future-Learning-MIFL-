import type { Request, Response } from 'express';
import { ChatGroup } from '../schemas/models/chatGroup.model.js';
import { Message } from '../schemas/models/message.model.js';
import { User } from '../schemas/models/user.model.js';
import { NotificationService } from '../services/notification.service.js';
import { getPortalBaseUrl } from '../services/mail.service.js';
import { sanityService } from '../services/sanity.service.js';
import {
    getAllowedContactIds,
    canDirectMessage,
    isGroupMember,
    validateAttachments,
} from '../services/messaging.service.js';
import mongoose from 'mongoose';
import chalk from 'chalk';

export const createGroup = async (req: any, res: Response) => {
    try {
        const { name, description, members, classId, batchName } = req.body;
        const userId = req.user.id;
        const role = req.user.role;

        if (role !== 'admin' && role !== 'teacher') {
            return res.status(403).json({ message: 'Not authorized to create groups' });
        }

        if (!name || !String(name).trim()) {
            return res.status(400).json({ message: 'Group name is required' });
        }

        const rawMembers = Array.isArray(members) ? members : [];
        const validMembers = rawMembers.filter((m: unknown) => mongoose.Types.ObjectId.isValid(String(m)));
        const uniqueMembers = Array.from(new Set([...validMembers.map(String), String(userId)]));

        const groupData: Record<string, unknown> = {
            name: String(name).trim(),
            description: description ? String(description).trim() : undefined,
            creator: userId,
            members: uniqueMembers,
        };

        if (classId && batchName) {
            groupData.classBatch = { classId, batchName };
        }

        const newGroup = await ChatGroup.create(groupData);

        res.status(201).json({ group: newGroup });
    } catch (error) {
        console.error(chalk.red('[Chat] createGroup error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getUserGroups = async (req: any, res: Response) => {
    try {
        const userId = req.user.id;
        const role = req.user.role;

        const groups = role === 'admin'
            ? await ChatGroup.find({ isArchived: false }).select('-__v').sort({ updatedAt: -1 })
            : await ChatGroup.find({ members: userId, isArchived: false }).select('-__v').sort({ updatedAt: -1 });

        res.status(200).json({ groups });
    } catch (error) {
        console.error(chalk.red('[Chat] getUserGroups error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getAllowedContacts = async (req: any, res: Response) => {
    try {
        const userId = String(req.user.id);
        const role = String(req.user.role);

        const allowedIds = await getAllowedContactIds(userId, role);
        const contactIds = Array.from(allowedIds);

        const contacts = contactIds.length > 0
            ? await User.find({ _id: { $in: contactIds } }).select('_id name role profilePicture')
            : [];

        const filteredContacts = contacts.filter((c) => String(c._id) !== userId);
        res.status(200).json({ contacts: filteredContacts });
    } catch (error) {
        console.error(chalk.red('[Chat] getAllowedContacts error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getChatHistory = async (req: any, res: Response) => {
    try {
        const userId = String(req.user.id);
        const role = String(req.user.role);
        const { partnerId, groupId } = req.query;

        let messages = [];

        if (groupId) {
            if (!mongoose.Types.ObjectId.isValid(String(groupId))) {
                return res.status(400).json({ message: 'Invalid group ID' });
            }
            const group = await ChatGroup.findById(groupId);
            if (!isGroupMember(group, userId, role)) {
                return res.status(403).json({ message: 'Access denied' });
            }
            messages = await Message.find({ group: groupId })
                .populate('sender', 'name profilePicture role')
                .sort({ createdAt: 1 });
        } else if (partnerId) {
            const allowed = await canDirectMessage(userId, role, String(partnerId));
            if (!allowed) {
                return res.status(403).json({ message: 'Not authorized to access this conversation' });
            }
            messages = await Message.find({
                group: { $exists: false },
                $or: [
                    { sender: userId, receiver: partnerId },
                    { sender: partnerId, receiver: userId },
                ],
            })
                .populate('sender', 'name profilePicture role')
                .sort({ createdAt: 1 });
        } else {
            return res.status(400).json({ message: 'Must provide partnerId or groupId' });
        }

        res.status(200).json({ messages });
    } catch (error) {
        console.error(chalk.red('[Chat] getChatHistory error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getUnreadCounts = async (req: any, res: Response) => {
    try {
        const userId = String(req.user.id);
        const userObjectId = new mongoose.Types.ObjectId(userId);

        // 1. Direct Messages Unread Count (use ObjectId in aggregate $match!)
        const unreadDMs = await Message.aggregate([
            { $match: { receiver: userObjectId, isRead: false, group: { $exists: false } } },
            { $group: { _id: '$sender', count: { $sum: 1 } } },
        ]);

        const dmUnread: Record<string, number> = {};
        unreadDMs.forEach((dm) => {
            if (dm._id) dmUnread[dm._id.toString()] = dm.count;
        });

        // 2. Group Messages Unread Count (exclude own messages & use ObjectId)
        const userGroups = await ChatGroup.find({ members: userObjectId, isArchived: false }).select('_id');
        const groupIds = userGroups.map((g) => g._id);

        const unreadGroups = groupIds.length > 0
            ? await Message.aggregate([
                {
                    $match: {
                        group: { $in: groupIds },
                        sender: { $ne: userObjectId },
                        readBy: { $ne: userObjectId },
                    },
                },
                { $group: { _id: '$group', count: { $sum: 1 } } },
            ])
            : [];

        const groupUnread: Record<string, number> = {};
        unreadGroups.forEach((g) => {
            if (g._id) groupUnread[g._id.toString()] = g.count;
        });

        res.status(200).json({ dmUnread, groupUnread });
    } catch (error) {
        console.error(chalk.red('[Chat] getUnreadCounts error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Mark direct or group messages as read over REST (essential for Vercel serverless polling mode)
 */
export const markMessagesRead = async (req: any, res: Response) => {
    try {
        const userId = String(req.user.id);
        const role = String(req.user.role);
        const { messageIds, partnerId, groupId } = req.body || {};

        const validIds = Array.isArray(messageIds)
            ? messageIds.filter((id: unknown) => mongoose.Types.ObjectId.isValid(String(id)))
            : [];

        if (groupId) {
            if (!mongoose.Types.ObjectId.isValid(String(groupId))) {
                return res.status(400).json({ message: 'Invalid group ID' });
            }
            const group = await ChatGroup.findById(groupId);
            if (!isGroupMember(group, userId, role)) {
                return res.status(403).json({ message: 'Access denied' });
            }

            const filter: Record<string, unknown> = {
                group: groupId,
                sender: { $ne: userId },
                readBy: { $ne: userId },
            };
            if (validIds.length > 0) filter._id = { $in: validIds };

            await Message.updateMany(filter, { $addToSet: { readBy: userId } });

            if (req.io && validIds.length > 0) {
                req.io.to(`group:${groupId}`).emit('readReceipt', { messageIds: validIds, readBy: userId, groupId });
            }
            return res.status(200).json({ message: 'Group messages marked as read' });
        }

        if (partnerId || validIds.length > 0) {
            const filter: Record<string, unknown> = {
                receiver: userId,
                isRead: false,
            };
            if (partnerId && mongoose.Types.ObjectId.isValid(String(partnerId))) {
                filter.sender = partnerId;
            }
            if (validIds.length > 0) {
                filter._id = { $in: validIds };
            }

            await Message.updateMany(filter, { $set: { isRead: true } });

            if (req.io && validIds.length > 0) {
                const targetSender = partnerId
                    ? String(partnerId)
                    : String((await Message.findById(validIds[0]).select('sender'))?.sender || '');
                if (targetSender) {
                    req.io.to(targetSender).emit('readReceipt', { messageIds: validIds, readBy: userId });
                }
            }
            return res.status(200).json({ message: 'Messages marked as read' });
        }

        return res.status(400).json({ message: 'Provide groupId, partnerId, or messageIds' });
    } catch (error) {
        console.error(chalk.red('[Chat] markMessagesRead error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const syncData = async (req: any, res: Response) => {
    try {
        const userId = String(req.user.id);
        const { since } = req.query;

        const lastSync = since ? new Date(String(since)) : new Date(Date.now() - 60 * 60 * 1000);
        const safeLastSync = Number.isNaN(lastSync.getTime()) ? new Date(Date.now() - 60 * 60 * 1000) : lastSync;
        const now = new Date();

        const userGroups = await ChatGroup.find({ members: userId, isArchived: false }).select('_id');
        const groupIds = userGroups.map((g) => g._id);

        const newMessages = await Message.find({
            $or: [
                { receiver: userId, createdAt: { $gt: safeLastSync } },
                { group: { $in: groupIds }, createdAt: { $gt: safeLastSync } },
            ],
            sender: { $ne: userId },
        })
            .populate('sender', 'name profilePicture role')
            .sort({ createdAt: 1 })
            .limit(50);

        res.status(200).json({
            newMessages,
            timestamp: now.toISOString(),
        });
    } catch (error) {
        console.error(chalk.red('[Chat] syncData error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const uploadAttachment = async (req: Request, res: Response) => {
    try {
        if (!req.file) {
            return res.status(400).json({ message: 'No file uploaded' });
        }
        if (!sanityService.isConfigured()) {
            return res.status(503).json({ message: 'File storage service is not configured' });
        }

        const asset = await sanityService.uploadAsset(req.file.buffer, req.file.originalname, req.file.mimetype);

        res.status(201).json({
            url: asset.url,
            filename: req.file.originalname,
            contentType: req.file.mimetype,
        });
    } catch (error) {
        console.error(chalk.red('[Chat] uploadAttachment error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const updateGroup = async (req: any, res: Response) => {
    try {
        const { id } = req.params;
        const { name, description, members } = req.body;
        const userId = String(req.user.id);
        const role = String(req.user.role);

        const group = await ChatGroup.findById(id);
        if (!group) return res.status(404).json({ message: 'Group not found' });

        if (group.creator.toString() !== userId && role !== 'admin') {
            return res.status(403).json({ message: 'Not authorized to edit this group' });
        }

        if (name && String(name).trim()) group.name = String(name).trim();
        if (description !== undefined) group.description = String(description).trim();
        if (Array.isArray(members)) {
            const validMembers = members.filter((m: unknown) => mongoose.Types.ObjectId.isValid(String(m)));
            const uniqueMembers = Array.from(new Set([...validMembers.map(String), group.creator.toString()]));
            group.members = uniqueMembers as any;
        }

        await group.save();
        res.status(200).json({ group });
    } catch (error) {
        console.error(chalk.red('[Chat] updateGroup error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const deleteMessage = async (req: any, res: Response) => {
    try {
        const { id } = req.params;
        const role = req.user.role;

        if (role !== 'admin') {
            return res.status(403).json({ message: 'Only admins can delete messages' });
        }

        const message = await Message.findByIdAndDelete(id);
        if (!message) return res.status(404).json({ message: 'Message not found' });

        // Best-effort Sanity asset cleanup for unreferenced attachments
        if (Array.isArray(message.attachments) && message.attachments.length > 0) {
            await Promise.allSettled(
                message.attachments.map(async (url) => {
                    const stillReferenced = await Message.exists({ attachments: url });
                    if (!stillReferenced) {
                        await sanityService.deleteAssetByUrl(url);
                    }
                })
            );
        }

        res.status(200).json({ message: 'Message deleted successfully' });
    } catch (error) {
        console.error(chalk.red('[Chat] deleteMessage error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const sendMessage = async (req: any, res: Response) => {
    try {
        const userId = String(req.user.id);
        const role = String(req.user.role);
        const { receiver, groupId, content, attachments } = req.body;

        const trimmedContent = typeof content === 'string' ? content.trim() : '';
        const validatedAttachments = validateAttachments(attachments);
        if (!validatedAttachments.valid) {
            return res.status(400).json({ message: validatedAttachments.error });
        }

        if (!trimmedContent && validatedAttachments.urls.length === 0) {
            return res.status(400).json({ message: 'Content or attachment is required' });
        }

        const messageData: Record<string, unknown> = {
            sender: userId,
            content: trimmedContent || 'Shared an attachment',
            attachments: validatedAttachments.urls,
        };

        if (groupId) {
            if (!mongoose.Types.ObjectId.isValid(String(groupId))) {
                return res.status(400).json({ message: 'Invalid group ID' });
            }
            const group = await ChatGroup.findById(groupId);
            if (!isGroupMember(group, userId, role)) {
                return res.status(403).json({ message: 'Access denied' });
            }
            messageData.group = groupId;
        } else if (receiver) {
            const allowed = await canDirectMessage(userId, role, String(receiver));
            if (!allowed) {
                return res.status(403).json({ message: 'Not authorized to message this user' });
            }
            messageData.receiver = receiver;
        } else {
            return res.status(400).json({ message: 'Must provide receiver or groupId' });
        }

        const newMessageRaw = await Message.create(messageData);
        const newMessage = await Message.findById(newMessageRaw._id).populate('sender', 'name profilePicture role');

        if (req.io) {
            if (groupId) {
                req.io.to(`group:${groupId}`).emit('receiveMessage', newMessage);
            } else if (receiver) {
                req.io.to(String(receiver)).emit('receiveMessage', newMessage);
                req.io.to(userId).emit('messageSent', newMessage);
            }
        }

        if (receiver) {
            try {
                const isOnline = (req.io?.sockets.adapter.rooms.get(String(receiver))?.size ?? 0) > 0;
                if (!isOnline) {
                    const protocol = String(req.headers['x-forwarded-proto'] || req.protocol);
                    const baseUrl = getPortalBaseUrl(req.get('host'), protocol);
                    await NotificationService.sendThrottledMessageAlert({
                        senderId: userId,
                        senderName: (newMessage?.sender as any)?.name || 'Someone',
                        recipientId: String(receiver),
                        content: String(messageData.content),
                        baseUrl,
                    });
                }
            } catch (err) {
                console.error('[Chat Controller] Offline notification error:', err);
            }
        }

        res.status(201).json({ message: newMessage });
    } catch (error) {
        console.error(chalk.red('[Chat] sendMessage error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};
