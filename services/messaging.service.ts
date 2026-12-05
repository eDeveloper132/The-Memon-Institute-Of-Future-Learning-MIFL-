import mongoose from 'mongoose';
import { User } from '../schemas/models/user.model.js';
import { Class } from '../schemas/models/class.model.js';
import { Course } from '../schemas/models/course.model.js';
import { Message } from '../schemas/models/message.model.js';
import { isSafeAssetUrl } from './sanity.service.js';

const MAX_ATTACHMENTS_PER_MESSAGE = 5;

/**
 * Resolve all user IDs the given user is allowed to initiate direct messages with.
 * Uses batched queries (eliminating N+1 lookups) and includes class batches + course relationships.
 */
export async function getAllowedContactIds(userId: string, role: string): Promise<Set<string>> {
    const allowedIds = new Set<string>();

    if (role === 'admin') {
        const allUsers = await User.find({ _id: { $ne: userId } }).select('_id');
        allUsers.forEach((u) => allowedIds.add(String(u._id)));
        return allowedIds;
    }

    const admins = await User.find({ role: 'admin' }).select('_id');
    admins.forEach((a) => allowedIds.add(String(a._id)));

    if (role === 'teacher') {
        const [teachers, classes, courses] = await Promise.all([
            User.find({ role: 'teacher' }).select('_id'),
            Class.find({ classTeacher: userId }).select('students batches'),
            Course.find({ teacher: userId }).select('enrolledStudents batches'),
        ]);

        teachers.forEach((t) => allowedIds.add(String(t._id)));

        const studentIds = new Set<string>();
        for (const cls of classes) {
            cls.students?.forEach((s) => studentIds.add(String(s)));
            cls.batches?.forEach((b) => b.students?.forEach((s) => studentIds.add(String(s))));
        }
        for (const course of courses) {
            course.enrolledStudents?.forEach((s) => studentIds.add(String(s)));
            course.batches?.forEach((b) => b.students?.forEach((s) => studentIds.add(String(s))));
        }

        studentIds.forEach((sid) => allowedIds.add(sid));

        if (studentIds.size > 0) {
            const studentsWithParents = await User.find({
                _id: { $in: Array.from(studentIds) },
                parent: { $exists: true, $ne: null },
            }).select('parent');
            studentsWithParents.forEach((s) => {
                if (s.parent) allowedIds.add(String(s.parent));
            });
        }
    } else if (role === 'student') {
        const [teachers, student] = await Promise.all([
            User.find({ role: 'teacher' }).select('_id'),
            User.findById(userId).select('currentClass'),
        ]);

        teachers.forEach((t) => allowedIds.add(String(t._id)));

        if (student?.currentClass) {
            const cls = await Class.findById(student.currentClass).select('students batches classTeacher');
            if (cls) {
                if (cls.classTeacher) allowedIds.add(String(cls.classTeacher));
                cls.students?.forEach((s) => allowedIds.add(String(s)));
                cls.batches?.forEach((b) => b.students?.forEach((s) => allowedIds.add(String(s))));
            }
        }
    } else if (role === 'parent') {
        const children = await User.find({ parent: userId }).select('_id currentClass');
        const childIds = children.map((c) => c._id);
        const classIds = children
            .map((c) => c.currentClass)
            .filter((cid): cid is NonNullable<typeof cid> => Boolean(cid));

        const [classes, courses] = await Promise.all([
            classIds.length > 0 ? Class.find({ _id: { $in: classIds } }).select('classTeacher') : Promise.resolve([]),
            childIds.length > 0
                ? Course.find({
                    $or: [
                        { enrolledStudents: { $in: childIds } },
                        { 'batches.students': { $in: childIds } },
                    ],
                }).select('teacher')
                : Promise.resolve([]),
        ]);

        classes.forEach((cls) => {
            if (cls.classTeacher) allowedIds.add(String(cls.classTeacher));
        });
        courses.forEach((course) => {
            if (course.teacher) allowedIds.add(String(course.teacher));
        });
    }

    allowedIds.delete(String(userId));
    return allowedIds;
}

/**
 * Verify whether userId (with role) is authorized to exchange direct messages or read DM history with targetUserId.
 * Allows contacts in their role scope OR existing historical DM partners (backward-compatible).
 */
export async function canDirectMessage(userId: string, role: string, targetUserId: string): Promise<boolean> {
    if (!targetUserId || String(userId) === String(targetUserId)) return false;
    if (!mongoose.Types.ObjectId.isValid(String(targetUserId))) return false;

    const targetExists = await User.exists({ _id: targetUserId });
    if (!targetExists) return false;

    if (role === 'admin') return true;

    const allowedIds = await getAllowedContactIds(String(userId), role);
    if (allowedIds.has(String(targetUserId))) return true;

    // Preserve access to pre-existing direct conversations
    const existingConversation = await Message.exists({
        group: { $exists: false },
        $or: [
            { sender: userId, receiver: targetUserId },
            { sender: targetUserId, receiver: userId },
        ],
    });
    return Boolean(existingConversation);
}

/**
 * Safe membership check comparing stringified IDs (avoids ObjectId vs string .includes() bugs).
 */
export function isGroupMember(group: { members?: unknown[] } | null | undefined, userId: string, role: string): boolean {
    if (!group) return false;
    if (role === 'admin') return true;
    return Array.isArray(group.members) && group.members.some((m) => String(m) === String(userId));
}

/**
 * Validate attachment URLs on incoming messages to prevent XSS / javascript: URLs and oversized payloads.
 */
export function validateAttachments(attachments: unknown): {
    valid: boolean;
    urls: string[];
    error?: string;
} {
    if (attachments === undefined || attachments === null) {
        return { valid: true, urls: [] };
    }
    if (!Array.isArray(attachments)) {
        return { valid: false, urls: [], error: 'Attachments must be an array of URLs' };
    }
    if (attachments.length > MAX_ATTACHMENTS_PER_MESSAGE) {
        return { valid: false, urls: [], error: `Maximum ${MAX_ATTACHMENTS_PER_MESSAGE} attachments per message` };
    }

    const urls: string[] = [];
    for (const item of attachments) {
        if (typeof item !== 'string' || !isSafeAssetUrl(item)) {
            return { valid: false, urls: [], error: 'Invalid or unsafe attachment URL' };
        }
        urls.push(item.trim());
    }

    return { valid: true, urls };
}
