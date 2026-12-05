import type { Response } from 'express';
import { Notification } from '../schemas/models/notification.model.js';
import { User } from '../schemas/models/user.model.js';
import chalk from 'chalk';

function buildNotExpiredFilter(now: Date): Record<string, unknown> {
    return {
        $or: [
            { expiresAt: null },
            { expiresAt: { $exists: false } },
            { expiresAt: { $gt: now } },
        ],
    };
}

/**
 * Get user notifications with expiration filtering, status filter, and accurate unreadCount
 */
export const getNotifications = async (req: any, res: Response) => {
    try {
        const userId = req.user.id;
        const { status, limit: rawLimit } = req.query; // 'unread', 'read', 'all'
        const limit = Math.min(Math.max(parseInt(String(rawLimit || '50'), 10) || 50, 1), 100);
        const now = new Date();
        const notExpired = buildNotExpiredFilter(now);

        const query: Record<string, unknown> = {
            recipient: userId,
            ...notExpired,
        };
        if (status === 'unread') query.readAt = null;
        else if (status === 'read') query.readAt = { $ne: null };

        const [notifications, unreadCount] = await Promise.all([
            Notification.find(query).sort({ createdAt: -1 }).limit(limit),
            Notification.countDocuments({
                recipient: userId,
                readAt: null,
                ...notExpired,
            }),
        ]);

        res.status(200).json({ notifications, unreadCount });
    } catch (error) {
        console.error(chalk.red('[Notification Controller] getNotifications error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Mark a specific notification as read
 */
export const markAsRead = async (req: any, res: Response) => {
    try {
        const { id } = req.params;
        const userId = req.user.id;

        const notification = await Notification.findOneAndUpdate(
            { _id: id, recipient: userId },
            { $set: { readAt: new Date() } },
            { new: true }
        );

        if (!notification) {
            return res.status(404).json({ message: 'Notification not found' });
        }

        res.status(200).json({ message: 'Notification marked as read', notification });
    } catch (error) {
        console.error(chalk.red('[Notification Controller] markAsRead error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Mark a specific notification as unread
 */
export const markAsUnread = async (req: any, res: Response) => {
    try {
        const { id } = req.params;
        const userId = req.user.id;

        const notification = await Notification.findOneAndUpdate(
            { _id: id, recipient: userId },
            { $unset: { readAt: 1 } },
            { new: true }
        );

        if (!notification) {
            return res.status(404).json({ message: 'Notification not found' });
        }

        res.status(200).json({ message: 'Notification marked as unread', notification });
    } catch (error) {
        console.error(chalk.red('[Notification Controller] markAsUnread error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Mark all notifications as read for the current user
 */
export const markAllAsRead = async (req: any, res: Response) => {
    try {
        const userId = req.user.id;

        await Notification.updateMany(
            { recipient: userId, readAt: null },
            { $set: { readAt: new Date() } }
        );

        res.status(200).json({ message: 'All notifications marked as read' });
    } catch (error) {
        console.error(chalk.red('[Notification Controller] markAllAsRead error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Dismiss / archive a single notification belonging to the current user
 */
export const deleteNotification = async (req: any, res: Response) => {
    try {
        const { id } = req.params;
        const userId = req.user.id;

        const deleted = await Notification.findOneAndDelete({ _id: id, recipient: userId });
        if (!deleted) {
            return res.status(404).json({ message: 'Notification not found' });
        }

        res.status(200).json({ message: 'Notification dismissed' });
    } catch (error) {
        console.error(chalk.red('[Notification Controller] deleteNotification error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Clear already-read notifications belonging to the current user
 */
export const clearReadNotifications = async (req: any, res: Response) => {
    try {
        const userId = req.user.id;

        const result = await Notification.deleteMany({
            recipient: userId,
            readAt: { $ne: null },
        });

        res.status(200).json({
            message: 'Read notifications cleared',
            deletedCount: result.deletedCount,
        });
    } catch (error) {
        console.error(chalk.red('[Notification Controller] clearReadNotifications error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Get notification preferences
 */
export const getPreferences = async (req: any, res: Response) => {
    try {
        const userId = req.user.id;
        const user = await User.findById(userId).select('notificationPrefs');

        if (!user) return res.status(404).json({ message: 'User not found' });

        res.status(200).json({ preferences: user.notificationPrefs });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Update notification preferences (partial PATCH safe)
 */
export const updatePreferences = async (req: any, res: Response) => {
    try {
        const userId = req.user.id;
        const { email, socket, inApp } = req.body;
        const updateFields: Record<string, boolean> = {};
        if (typeof email === 'boolean') updateFields['notificationPrefs.email'] = email;
        if (typeof socket === 'boolean') updateFields['notificationPrefs.socket'] = socket;
        if (typeof inApp === 'boolean') updateFields['notificationPrefs.inApp'] = inApp;

        if (Object.keys(updateFields).length === 0) {
            return res.status(400).json({ message: 'No valid preference fields provided' });
        }

        const user = await User.findByIdAndUpdate(
            userId,
            { $set: updateFields },
            { new: true }
        ).select('notificationPrefs');

        if (!user) return res.status(404).json({ message: 'User not found' });

        res.status(200).json({ message: 'Preferences updated', preferences: user.notificationPrefs });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};
