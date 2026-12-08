import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import crypto from 'crypto';
import { User } from '../schemas/models/user.model.js';
import type { UserRole } from '../schemas/types/user.type.js';
import { Class } from '../schemas/models/class.model.js';
import { Course } from '../schemas/models/course.model.js';
import { Department } from '../schemas/models/department.model.js';
import { Attendance } from '../schemas/models/attendance.model.js';
import { Fee } from '../schemas/models/fee.model.js';
import { Message } from '../schemas/models/message.model.js';
import { Notice } from '../schemas/models/notice.model.js';
import { EnrollmentRequest } from '../schemas/models/enrollmentRequest.model.js';
import { RoleService } from '../services/role.service.js';
import { NotificationService } from '../services/notification.service.js';
import { mailService, getPortalBaseUrl } from '../services/mail.service.js';
import { emailTemplates } from '../services/emailTemplates.js';
import { Assignment, Submission } from '../schemas/models/assignment.model.js';
import { Exam, Grade } from '../schemas/models/exam.model.js';
import { Quiz, QuizAttempt } from '../schemas/models/quiz.model.js';
import { Material } from '../schemas/models/material.model.js';
import { ActivityTime } from '../schemas/models/activityTime.model.js';
import { ChatGroup } from '../schemas/models/chatGroup.model.js';
import { RoleChangeLog } from '../schemas/models/roleChangeLog.model.js';
import { Notification } from '../schemas/models/notification.model.js';
import { parseCourseScheduleDates, parseCourseScheduleDays } from '../services/courseSchedule.service.js';
import chalk from 'chalk';

const VALID_ATTENDANCE_STATUSES = new Set(['present', 'absent', 'late', 'excused']);

function parseAdminLimit(raw: unknown, defaultLimit = 200, maxLimit = 500): number {
    const n = parseInt(String(raw || ''), 10);
    if (Number.isNaN(n) || n <= 0) return defaultLimit;
    return Math.min(n, maxLimit);
}

function getRequestBaseUrl(req: Request): string {
    const protocol = String(req.headers['x-forwarded-proto'] || req.protocol);
    return getPortalBaseUrl(req.get('host'), protocol);
}

/**
 * ADMIN - USER MANAGEMENT (Students & Teachers)
 */

export const getAllUsers = async (req: Request, res: Response) => {
    try {
        const { role, populate, details } = req.query;
        const limit = parseAdminLimit(req.query.limit, 250, 500);
        const query = role ? { role } : {};

        if (role === 'parent') {
            const parents = await User.find({ role: 'parent' })
                .select('-emailVerificationToken')
                .sort({ createdAt: -1 })
                .limit(limit);
            const parentIds = parents.map((p) => p._id);
            // Single batched query eliminates N+1 parent -> children fetches
            const allChildren = parentIds.length > 0
                ? await User.find({ parent: { $in: parentIds }, role: 'student' }).select('name email studentId parent')
                : [];
            const childrenByParent = new Map<string, any[]>();
            allChildren.forEach((child: any) => {
                const pid = String(child.parent);
                const list = childrenByParent.get(pid) || [];
                list.push(child);
                childrenByParent.set(pid, list);
            });
            const parentsWithChildren = parents.map((p) => ({
                ...p.toObject(),
                linkedStudents: childrenByParent.get(String(p._id)) || [],
            }));
            return res.status(200).json({ users: parentsWithChildren });
        }

        let usersQuery = User.find(query as any).select('-emailVerificationToken');

        if (role === 'student' || populate === 'true') {
            usersQuery = usersQuery
                .populate('currentClass', 'name gradeLevel')
                .populate('parent', 'name email phoneNumber');
        }

        if (role === 'teacher') {
            usersQuery = usersQuery.populate('department', 'name code');
        }

        const users = await usersQuery.sort({ createdAt: -1 }).limit(limit);

        if (role === 'student' && details === 'true') {
            if (users.length === 0) {
                return res.status(200).json({ users: [] });
            }

            const studentIds = users.map((u) => u._id);
            const studentIdSet = new Set(studentIds.map((id) => String(id)));
            const classIds = Array.from(
                new Set(
                    users
                        .map((u: any) => (u.currentClass?._id ? String(u.currentClass._id) : u.currentClass ? String(u.currentClass) : null))
                        .filter((cid): cid is string => typeof cid === 'string' && mongoose.Types.ObjectId.isValid(cid))
                )
            );

            // Batched parallel queries (zero N+1) for comprehensive student directory details
            const [classes, courses, pendingRequests, feeAgg, attendanceAgg] = await Promise.all([
                classIds.length > 0
                    ? Class.find({ _id: { $in: classIds } }).select('batches')
                    : Promise.resolve([]),
                Course.find({
                    $or: [
                        { enrolledStudents: { $in: studentIds } },
                        { 'batches.students': { $in: studentIds } },
                    ],
                }).select('title code enrolledStudents batches'),
                EnrollmentRequest.find({
                    student: { $in: studentIds },
                    status: 'pending',
                })
                    .select('student targetType targetId batchId batchName createdAt')
                    .populate('targetId', 'name title'),
                Fee.aggregate([
                    { $match: { student: { $in: studentIds } } },
                    {
                        $group: {
                            _id: '$student',
                            totalVouchers: { $sum: 1 },
                            unpaidCount: {
                                $sum: { $cond: [{ $ne: ['$status', 'paid'] }, 1, 0] },
                            },
                            overdueCount: {
                                $sum: { $cond: [{ $eq: ['$status', 'overdue'] }, 1, 0] },
                            },
                            totalDue: {
                                $sum: {
                                    $cond: [
                                        { $eq: ['$status', 'paid'] },
                                        0,
                                        { $max: [0, { $subtract: ['$amount', { $ifNull: ['$paidAmount', 0] }] }] },
                                    ],
                                },
                            },
                        },
                    },
                ]),
                Attendance.aggregate([
                    { $match: { student: { $in: studentIds } } },
                    {
                        $group: {
                            _id: '$student',
                            total: { $sum: 1 },
                            present: { $sum: { $cond: [{ $eq: ['$status', 'present'] }, 1, 0] } },
                            absent: { $sum: { $cond: [{ $eq: ['$status', 'absent'] }, 1, 0] } },
                            late: { $sum: { $cond: [{ $eq: ['$status', 'late'] }, 1, 0] } },
                            excused: { $sum: { $cond: [{ $eq: ['$status', 'excused'] }, 1, 0] } },
                        },
                    },
                ]),
            ]);

            // Map classId + studentId -> classBatchName
            const classBatchByKey = new Map<string, string>();
            (classes as any[]).forEach((cls: any) => {
                const cid = String(cls._id);
                (cls.batches || []).forEach((batch: any) => {
                    (batch.students || []).forEach((sid: any) => {
                        const sKey = String(sid);
                        if (studentIdSet.has(sKey)) {
                            classBatchByKey.set(`${cid}:${sKey}`, batch.name || 'Unnamed Batch');
                        }
                    });
                });
            });

            // Map studentId -> enrolledCourses (with exact course batch info)
            const coursesByStudent = new Map<string, any[]>();
            (courses as any[]).forEach((course: any) => {
                const matchedStudentsInBatches = new Set<string>();
                (course.batches || []).forEach((batch: any) => {
                    (batch.students || []).forEach((sid: any) => {
                        const sKey = String(sid);
                        if (!studentIdSet.has(sKey)) return;
                        matchedStudentsInBatches.add(sKey);
                        const list = coursesByStudent.get(sKey) || [];
                        list.push({
                            _id: String(course._id),
                            title: course.title,
                            code: course.code || '',
                            batchId: batch._id ? String(batch._id) : null,
                            batchName: batch.name || null,
                        });
                        coursesByStudent.set(sKey, list);
                    });
                });

                (course.enrolledStudents || []).forEach((sid: any) => {
                    const sKey = String(sid);
                    if (!studentIdSet.has(sKey) || matchedStudentsInBatches.has(sKey)) return;
                    const list = coursesByStudent.get(sKey) || [];
                    list.push({
                        _id: String(course._id),
                        title: course.title,
                        code: course.code || '',
                        batchId: null,
                        batchName: null,
                    });
                    coursesByStudent.set(sKey, list);
                });
            });

            // Map studentId -> pendingRequests
            const pendingByStudent = new Map<string, any[]>();
            (pendingRequests as any[]).forEach((reqDoc: any) => {
                const sKey = String(reqDoc.student);
                const list = pendingByStudent.get(sKey) || [];
                list.push({
                    _id: String(reqDoc._id),
                    targetType: reqDoc.targetType,
                    targetName: reqDoc.targetId?.title || reqDoc.targetId?.name || reqDoc.targetType,
                    batchName: reqDoc.batchName || null,
                    createdAt: reqDoc.createdAt || null,
                });
                pendingByStudent.set(sKey, list);
            });

            // Map studentId -> feeSummary
            const feeByStudent = new Map<string, any>();
            (feeAgg as any[]).forEach((row: any) => {
                feeByStudent.set(String(row._id), {
                    totalVouchers: row.totalVouchers || 0,
                    unpaidCount: row.unpaidCount || 0,
                    overdueCount: row.overdueCount || 0,
                    totalDue: Math.round((row.totalDue || 0) * 100) / 100,
                });
            });

            // Map studentId -> attendanceSummary
            const attendanceByStudent = new Map<string, any>();
            (attendanceAgg as any[]).forEach((row: any) => {
                const total = row.total || 0;
                const present = row.present || 0;
                attendanceByStudent.set(String(row._id), {
                    total,
                    present,
                    absent: row.absent || 0,
                    late: row.late || 0,
                    excused: row.excused || 0,
                    percentage: total > 0 ? Math.round((present / total) * 100) : null,
                });
            });

            const enrichedStudents = users.map((u: any) => {
                const obj = typeof u.toObject === 'function' ? u.toObject() : { ...u };
                const sKey = String(obj._id);
                const cid = obj.currentClass?._id ? String(obj.currentClass._id) : obj.currentClass ? String(obj.currentClass) : null;
                return {
                    ...obj,
                    classBatchName: cid ? (classBatchByKey.get(`${cid}:${sKey}`) || null) : null,
                    enrolledCourses: coursesByStudent.get(sKey) || [],
                    pendingRequests: pendingByStudent.get(sKey) || [],
                    feeSummary: feeByStudent.get(sKey) || {
                        totalVouchers: 0,
                        unpaidCount: 0,
                        overdueCount: 0,
                        totalDue: 0,
                    },
                    attendanceSummary: attendanceByStudent.get(sKey) || {
                        total: 0,
                        present: 0,
                        absent: 0,
                        late: 0,
                        excused: 0,
                        percentage: null,
                    },
                };
            });

            return res.status(200).json({ users: enrichedStudents });
        }

        if (role === 'teacher' && details === 'true') {
            if (users.length === 0) {
                return res.status(200).json({ users: [] });
            }

            const teacherIds = users.map((u) => u._id);

            // Batched parallel queries (zero N+1) for comprehensive faculty directory details
            const [classes, courses, headedDepts, activeAssignments, attendanceAgg] = await Promise.all([
                Class.find({ classTeacher: { $in: teacherIds } }).select(
                    'name section gradeLevel students batches classTeacher classCurriculumSections classCurriculumLocked'
                ),
                Course.find({ teacher: { $in: teacherIds } }).select(
                    'title code enrolledStudents batches teacher curriculumSections curriculumLocked'
                ),
                Department.find({ headOfDepartment: { $in: teacherIds } }).select('name code headOfDepartment'),
                Assignment.find({ teacher: { $in: teacherIds }, isArchived: { $ne: true } }).select('_id teacher'),
                Attendance.aggregate([
                    { $match: { student: { $in: teacherIds } } },
                    {
                        $group: {
                            _id: '$student',
                            total: { $sum: 1 },
                            present: { $sum: { $cond: [{ $eq: ['$status', 'present'] }, 1, 0] } },
                            absent: { $sum: { $cond: [{ $eq: ['$status', 'absent'] }, 1, 0] } },
                            late: { $sum: { $cond: [{ $eq: ['$status', 'late'] }, 1, 0] } },
                            excused: { $sum: { $cond: [{ $eq: ['$status', 'excused'] }, 1, 0] } },
                        },
                    },
                ]),
            ]);

            const assignmentIds = (activeAssignments as any[]).map((a: any) => a._id);
            const assignmentOwnerById = new Map<string, string>();
            const assignmentsCountByTeacher = new Map<string, number>();
            (activeAssignments as any[]).forEach((a: any) => {
                const tKey = String(a.teacher);
                assignmentOwnerById.set(String(a._id), tKey);
                assignmentsCountByTeacher.set(tKey, (assignmentsCountByTeacher.get(tKey) || 0) + 1);
            });

            const pendingGradingByTeacher = new Map<string, number>();
            if (assignmentIds.length > 0) {
                const submissionAgg = await Submission.aggregate([
                    {
                        $match: {
                            assignment: { $in: assignmentIds },
                            status: { $in: ['submitted', 'late'] },
                        },
                    },
                    { $group: { _id: '$assignment', count: { $sum: 1 } } },
                ]);
                (submissionAgg as any[]).forEach((row: any) => {
                    const tKey = assignmentOwnerById.get(String(row._id));
                    if (!tKey) return;
                    pendingGradingByTeacher.set(tKey, (pendingGradingByTeacher.get(tKey) || 0) + (row.count || 0));
                });
            }

            const studentsReachedByTeacher = new Map<string, Set<string>>();
            const addReachedStudent = (tKey: string, sid: any) => {
                const set = studentsReachedByTeacher.get(tKey) || new Set<string>();
                set.add(String(sid));
                studentsReachedByTeacher.set(tKey, set);
            };

            const classesByTeacher = new Map<string, any[]>();
            (classes as any[]).forEach((cls: any) => {
                const tKey = String(cls.classTeacher);
                const uniqueStudents = new Set<string>();
                (cls.students || []).forEach((sid: any) => {
                    uniqueStudents.add(String(sid));
                    addReachedStudent(tKey, sid);
                });
                const batchNames: string[] = [];
                (cls.batches || []).forEach((b: any) => {
                    if (b?.name) batchNames.push(b.name);
                    (b.students || []).forEach((sid: any) => {
                        uniqueStudents.add(String(sid));
                        addReachedStudent(tKey, sid);
                    });
                });
                const curriculumModulesCount = (cls.classCurriculumSections || []).reduce(
                    (sum: number, sec: any) => sum + ((sec?.modules || []).length),
                    0
                );
                const list = classesByTeacher.get(tKey) || [];
                list.push({
                    _id: String(cls._id),
                    name: cls.name,
                    section: cls.section || '',
                    gradeLevel: cls.gradeLevel || '',
                    studentCount: uniqueStudents.size,
                    batchNames,
                    curriculumModulesCount,
                    curriculumLocked: Boolean(cls.classCurriculumLocked),
                });
                classesByTeacher.set(tKey, list);
            });

            const coursesByTeacher = new Map<string, any[]>();
            (courses as any[]).forEach((course: any) => {
                const tKey = String(course.teacher);
                const uniqueStudents = new Set<string>();
                (course.enrolledStudents || []).forEach((sid: any) => {
                    uniqueStudents.add(String(sid));
                    addReachedStudent(tKey, sid);
                });
                const batchNames: string[] = [];
                (course.batches || []).forEach((b: any) => {
                    if (b?.name) batchNames.push(b.name);
                    (b.students || []).forEach((sid: any) => {
                        uniqueStudents.add(String(sid));
                        addReachedStudent(tKey, sid);
                    });
                });
                const curriculumModulesCount = (course.curriculumSections || []).reduce(
                    (sum: number, sec: any) => sum + ((sec?.modules || []).length),
                    0
                );
                const list = coursesByTeacher.get(tKey) || [];
                list.push({
                    _id: String(course._id),
                    title: course.title,
                    code: course.code || '',
                    studentCount: uniqueStudents.size,
                    batchNames,
                    curriculumModulesCount,
                    curriculumLocked: Boolean(course.curriculumLocked),
                });
                coursesByTeacher.set(tKey, list);
            });

            const headedDeptsByTeacher = new Map<string, any[]>();
            (headedDepts as any[]).forEach((dept: any) => {
                const tKey = String(dept.headOfDepartment);
                const list = headedDeptsByTeacher.get(tKey) || [];
                list.push({ _id: String(dept._id), name: dept.name, code: dept.code || '' });
                headedDeptsByTeacher.set(tKey, list);
            });

            const attendanceByTeacher = new Map<string, any>();
            (attendanceAgg as any[]).forEach((row: any) => {
                const total = row.total || 0;
                const present = row.present || 0;
                attendanceByTeacher.set(String(row._id), {
                    total,
                    present,
                    absent: row.absent || 0,
                    late: row.late || 0,
                    excused: row.excused || 0,
                    percentage: total > 0 ? Math.round((present / total) * 100) : null,
                });
            });

            const enrichedTeachers = users.map((u: any) => {
                const obj = typeof u.toObject === 'function' ? u.toObject() : { ...u };
                const tKey = String(obj._id);
                return {
                    ...obj,
                    assignedClasses: classesByTeacher.get(tKey) || [],
                    assignedCourses: coursesByTeacher.get(tKey) || [],
                    headedDepartments: headedDeptsByTeacher.get(tKey) || [],
                    assignmentsCount: assignmentsCountByTeacher.get(tKey) || 0,
                    pendingGradingCount: pendingGradingByTeacher.get(tKey) || 0,
                    totalStudentsReached: (studentsReachedByTeacher.get(tKey)?.size) || 0,
                    attendanceSummary: attendanceByTeacher.get(tKey) || {
                        total: 0,
                        present: 0,
                        absent: 0,
                        late: 0,
                        excused: 0,
                        percentage: null,
                    },
                };
            });

            return res.status(200).json({ users: enrichedTeachers });
        }

        res.status(200).json({ users });
    } catch (error) {
        console.error('[Admin] getAllUsers error:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const createUser = async (req: Request, res: Response) => {
    try {
        const { email } = req.body;
        if (!email) return res.status(400).json({ message: 'Email is required' });
        
        const sanitizedEmail = email.toLowerCase().trim();
        const exists = await User.findOne({ email: sanitizedEmail });
        if (exists) return res.status(400).json({ message: 'User already exists' });

        const isPreVerified = req.body.isEmailVerified === true;
        const verificationToken = isPreVerified ? undefined : crypto.randomBytes(32).toString('hex');

        const user = await User.create({
            ...req.body,
            email: sanitizedEmail,
            ...(verificationToken ? { emailVerificationToken: verificationToken } : {}),
        });

        try {
            const baseUrl = getRequestBaseUrl(req);
            const protocol = String(req.headers['x-forwarded-proto'] || req.protocol);
            const host = req.get('host');
            const verificationUrl = verificationToken && host
                ? `${protocol}://${host}/api/auth/verify-email/${verificationToken}`
                : verificationToken
                    ? `${baseUrl}/api/auth/verify-email/${verificationToken}`
                    : undefined;

            const accountCreatedOpts: { verificationUrl?: string; baseUrl?: string } = { baseUrl };
            if (verificationUrl) accountCreatedOpts.verificationUrl = verificationUrl;

            await mailService.sendMail({
                to: user.email,
                subject: 'Your MIFL Portal Account Has Been Created',
                html: emailTemplates.accountCreated(user.name, user.role, accountCreatedOpts),
            });
        } catch (mailErr) {
            console.error('[Admin] Welcome/verification email failed on createUser:', mailErr);
        }

        res.status(201).json({ message: 'User created successfully', user });
    } catch (error) {
        console.error('[Admin] Create user error:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const updateUser = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const user = await User.findById(id);
        if (!user) return res.status(404).json({ message: 'User not found' });

        const oldRole = user.role;
        const oldStatus = user.status;

        const updates = { ...req.body };
        if (updates.email) updates.email = updates.email.toLowerCase().trim();
        
        // Merge updates
        Object.assign(user, updates);
        
        await user.save();

        const roleChanged = oldRole !== user.role;
        const statusChanged = oldStatus !== user.status;

        if (roleChanged || statusChanged) {
            try {
                const baseUrl = getRequestBaseUrl(req);
                const summaryParts: string[] = [];
                if (roleChanged) summaryParts.push(`role changed from ${oldRole} to ${user.role}`);
                if (statusChanged) summaryParts.push(`account status changed to ${user.status}`);

                await NotificationService.send({
                    recipient: user._id as any,
                    type: 'SYSTEM',
                    title: roleChanged ? 'Account Role Updated' : 'Account Status Updated',
                    content: `An administrator updated your account: ${summaryParts.join(' and ')}.`,
                    data: {
                        template: 'account',
                        ...(roleChanged ? { oldRole, newRole: user.role } : {}),
                        ...(statusChanged ? { oldStatus, newStatus: user.status } : {}),
                        baseUrl,
                    },
                    priority: user.status === 'suspended' ? 'urgent' : 'high',
                });
            } catch (notifyErr) {
                console.error('[Admin] updateUser notification error:', notifyErr);
            }
        }

        res.status(200).json({ message: 'User updated successfully', user });
    } catch (error: any) {
        console.error('[Admin] Update user error:', error);
        if (error.code === 11000) {
            return res.status(400).json({ message: 'Duplicate field error: Email or Student ID already exists' });
        }
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const deleteUser = async (req: any, res: Response) => {
    try {
        const userId = String(req.params.id || '');
        if (!mongoose.Types.ObjectId.isValid(userId)) {
            return res.status(400).json({ message: 'Invalid user ID' });
        }
        if (userId === String(req.user?.id)) {
            return res.status(400).json({ message: 'You cannot delete your own active administrator account' });
        }

        const session = await mongoose.startSession();
        session.startTransaction();
        let committed = false;

        try {
            const user = await User.findById(userId).session(session);
            if (!user) {
                await session.abortTransaction();
                return res.status(404).json({ message: 'User not found' });
            }

            // Check ALL direct User references inside the transaction to prevent check-then-delete races
            const [
                hasAttendance,
                hasFees,
                hasGrades,
                hasAssignments,
                hasSubmissions,
                hasQuizzes,
                hasQuizAttempts,
                hasMaterials,
                hasActivityTime,
                hasEnrollmentHistoryOrAction,
                hasClasses,
                hasCourses,
                hasDepartmentHod,
                hasNotices,
                hasChatGroupCreated,
                hasMessages,
                hasRoleChangeLogs,
            ] = await Promise.all([
                Attendance.exists({ $or: [{ student: userId }, { recordedBy: userId }] }).session(session),
                Fee.exists({ student: userId }).session(session),
                Grade.exists({ $or: [{ student: userId }, { gradedBy: userId }] }).session(session),
                Assignment.exists({ teacher: userId }).session(session),
                Submission.exists({ $or: [{ student: userId }, { gradedBy: userId }] }).session(session),
                Quiz.exists({ teacher: userId }).session(session),
                QuizAttempt.exists({ student: userId }).session(session),
                Material.exists({ teacher: userId }).session(session),
                ActivityTime.exists({ $or: [{ student: userId }, { teacher: userId }] }).session(session),
                EnrollmentRequest.exists({
                    $or: [
                        { student: userId, status: { $ne: 'pending' } },
                        { processedBy: userId },
                    ],
                }).session(session),
                Class.exists({ classTeacher: userId }).session(session),
                Course.exists({ teacher: userId }).session(session),
                Department.exists({ headOfDepartment: userId }).session(session),
                Notice.exists({ author: userId }).session(session),
                ChatGroup.exists({ creator: userId }).session(session),
                Message.exists({ $or: [{ sender: userId }, { receiver: userId }] }).session(session),
                RoleChangeLog.exists({ $or: [{ user: userId }, { changedBy: userId }] }).session(session),
            ]);

            const hasHistoricalReferences = Boolean(
                hasAttendance ||
                hasFees ||
                hasGrades ||
                hasAssignments ||
                hasSubmissions ||
                hasQuizzes ||
                hasQuizAttempts ||
                hasMaterials ||
                hasActivityTime ||
                hasEnrollmentHistoryOrAction ||
                hasClasses ||
                hasCourses ||
                hasDepartmentHod ||
                hasNotices ||
                hasChatGroupCreated ||
                hasMessages ||
                hasRoleChangeLogs
            );

            // Step 1: Clean up active roster, group membership, pending enrollment & parent links sequentially before archive/delete
            await Class.updateMany(
                { $or: [{ students: userId }, { 'batches.students': userId }] },
                { $pull: { students: userId, 'batches.$[].students': userId } },
                { session }
            );
            await Course.updateMany(
                { $or: [{ enrolledStudents: userId }, { 'batches.students': userId }] },
                { $pull: { enrolledStudents: userId, 'batches.$[].students': userId } },
                { session }
            );
            await ChatGroup.updateMany(
                { members: userId },
                { $pull: { members: userId } },
                { session }
            );
            await EnrollmentRequest.updateMany(
                { student: userId, status: 'pending' },
                { $set: { status: 'cancelled' } },
                { session }
            );
            if (user.role === 'parent') {
                await User.updateMany(
                    { parent: userId },
                    { $unset: { parent: '', parentName: '', parentContact: '' } },
                    { session }
                );
            }

            if (hasHistoricalReferences) {
                // Preserve audit/academic/financial integrity by archiving (deactivating) instead of hard deleting
                await User.findByIdAndUpdate(
                    userId,
                    { $set: { status: 'inactive' }, $unset: { currentClass: '' } },
                    { session }
                );
                await session.commitTransaction();
                committed = true;
                return res.status(200).json({
                    message: 'User archived (deactivated) to preserve connected academic, audit, messaging, teaching, or financial records',
                    archived: true,
                });
            }

            // Step 2: Clean ephemeral notifications and read-receipt pointers BEFORE hard-deleting the user
            await Notification.deleteMany({ recipient: userId }, { session });
            await Message.updateMany({ readBy: userId }, { $pull: { readBy: userId } }, { session });
            await User.findByIdAndDelete(userId, { session });

            await session.commitTransaction();
            committed = true;
            res.status(200).json({ message: 'User deleted successfully', archived: false });
        } catch (txErr) {
            if (!committed) {
                await session.abortTransaction();
            }
            throw txErr;
        } finally {
            session.endSession();
        }
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * ADMIN - NOTICE MANAGEMENT
 */
export const crudNotices = {
    getAll: async (req: Request, res: Response) => {
        try {
            const limit = parseAdminLimit(req.query.limit, 200, 500);
            const notices = await Notice.find()
                .populate('targetClass', 'name')
                .sort({ isPinned: -1, createdAt: -1 })
                .limit(limit);
            res.status(200).json({ notices });
        } catch (error) {
            res.status(500).json({ message: 'Internal server error' });
        }
    },
    create: async (req: any, res: Response) => {
        try {
            const { sendEmail = true, title, content, audience, targetClass, type, expiryDate, isPinned } = req.body || {};

            if (!title || typeof title !== 'string' || !title.trim()) {
                return res.status(400).json({ message: 'Notice title is required' });
            }
            if (!content || typeof content !== 'string' || !content.trim()) {
                return res.status(400).json({ message: 'Notice content is required' });
            }

            const rawAudience: string[] = Array.isArray(audience) && audience.length > 0
                ? audience.map((a) => String(a))
                : ['all'];
            if (rawAudience.includes('all') && rawAudience.length > 1) {
                return res.status(400).json({
                    message: 'Audience "all" cannot be combined with specific role selections',
                });
            }
            if (targetClass && !mongoose.Types.ObjectId.isValid(String(targetClass))) {
                return res.status(400).json({ message: 'Invalid targetClass ID' });
            }

            const createData: Record<string, unknown> = {
                title: title.trim(),
                content: content.trim(),
                audience: rawAudience,
                type: type || 'admin',
                isPinned: Boolean(isPinned),
                author: req.user.id,
            };
            if (targetClass) createData.targetClass = targetClass;
            if (expiryDate) createData.expiryDate = expiryDate;

            const notice: any = await Notice.create(createData);

            // Populate author for notification metadata
            const populatedNotice = await Notice.findById(notice._id).populate('author', 'name');
            const authorName = (populatedNotice?.author as any)?.name || 'Admin';

            // Persist DB notifications, emit to targeted user socket rooms & send BCC email (no cross-role leak)
            try {
                const audienceList: string[] = Array.isArray(notice.audience) && notice.audience.length > 0
                    ? notice.audience
                    : ['all'];

                const recipientIds = new Set<string>();
                if (audienceList.includes('all')) {
                    const allUsers = await User.find({ status: { $ne: 'suspended' } }).select('_id');
                    allUsers.forEach((u) => recipientIds.add(String(u._id)));
                } else {
                    const roleMap: Record<string, UserRole> = {
                        students: 'student',
                        teachers: 'teacher',
                        parents: 'parent',
                        admins: 'admin',
                    };
                    const roles: UserRole[] = audienceList
                        .map((a) => roleMap[a])
                        .filter((r): r is UserRole => Boolean(r));

                    if (notice.targetClass && roles.includes('student')) {
                        const targetCls = await Class.findById(notice.targetClass).select('students batches');
                        targetCls?.students?.forEach((sid) => recipientIds.add(String(sid)));
                        targetCls?.batches?.forEach((b) => b.students?.forEach((sid) => recipientIds.add(String(sid))));

                        const nonStudentRoles = roles.filter((r) => r !== 'student');
                        if (nonStudentRoles.length > 0) {
                            const others = await User.find({ role: { $in: nonStudentRoles }, status: { $ne: 'suspended' } }).select('_id');
                            others.forEach((u) => recipientIds.add(String(u._id)));
                        }
                    } else if (roles.length > 0) {
                        const matched = await User.find({ role: { $in: roles }, status: { $ne: 'suspended' } }).select('_id');
                        matched.forEach((u) => recipientIds.add(String(u._id)));
                    }
                }

                // Do not email the author about their own notice
                recipientIds.delete(String(req.user.id));

                const baseUrl = getRequestBaseUrl(req);
                await NotificationService.sendToMany({
                    recipientIds: Array.from(recipientIds),
                    type: 'SYSTEM',
                    title: notice.title,
                    content: notice.content,
                    data: {
                        template: 'notice',
                        title: notice.title,
                        noticeContent: notice.content,
                        category: notice.type || 'admin',
                        priority: notice.isPinned ? 'high' : 'medium',
                        authorName,
                        noticeId: notice._id,
                        baseUrl,
                    },
                    priority: notice.isPinned ? 'high' : 'medium',
                    deliveryMode: 'bcc',
                    skipEmail: sendEmail === false,
                    baseUrl,
                });
            } catch (notifyErr) {
                console.error('[Admin] Notice email delivery error:', notifyErr);
            }

            res.status(201).json({ message: 'Notice created successfully', notice });
        } catch (error) {
            res.status(500).json({ message: 'Internal server error' });
        }
    },
    update: async (req: Request, res: Response) => {
        try {
            const { id } = req.params;
            const notice = await Notice.findByIdAndUpdate(id, req.body, { new: true });
            if (!notice) return res.status(404).json({ message: 'Notice not found' });
            res.status(200).json({ message: 'Notice updated successfully', notice });
        } catch (error) {
            res.status(500).json({ message: 'Internal server error' });
        }
    },
    delete: async (req: Request, res: Response) => {
        try {
            const { id } = req.params;
            await Notice.findByIdAndDelete(id);
            res.status(200).json({ message: 'Notice deleted successfully' });
        } catch (error) {
            res.status(500).json({ message: 'Internal server error' });
        }
    }
};

/**
 * ADMIN - CLASS & COURSE MANAGEMENT
 */

export const crudClasses = {
    getAll: async (req: Request, res: Response) => {
        const limit = parseAdminLimit(req.query.limit, 200, 500);
        const classes = await Class.find()
            .populate('classTeacher', 'name')
            .populate('batches.students', 'name email')
            .sort({ gradeLevel: 1 })
            .limit(limit);
        res.status(200).json({ classes });
    },
    create: async (req: Request, res: Response) => {
        const newClass = await Class.create(req.body);
        if (newClass.classTeacher) {
            try {
                const baseUrl = getRequestBaseUrl(req);
                await NotificationService.send({
                    recipient: newClass.classTeacher as any,
                    type: 'ACADEMIC',
                    title: 'Assigned as Class Teacher',
                    content: `You have been assigned as the class teacher for ${newClass.name}.`,
                    data: { title: newClass.name, className: newClass.name, baseUrl },
                    priority: 'high',
                });
            } catch (err) {
                console.error('[Admin] Class teacher notification error:', err);
            }
        }
        res.status(201).json({ message: 'Class created', class: newClass });
    },
    update: async (req: Request, res: Response) => {
        try {
            const { id } = req.params;
            if (!mongoose.Types.ObjectId.isValid(String(id))) {
                return res.status(400).json({ message: 'Invalid class ID' });
            }

            const oldClass = await Class.findById(id).select('classTeacher name students batches');
            if (!oldClass) return res.status(404).json({ message: 'Class not found' });

            const hasStudentsField = Object.prototype.hasOwnProperty.call(req.body || {}, 'students');
            const hasBatchesField = Object.prototype.hasOwnProperty.call(req.body || {}, 'batches');
            const hasRosterUpdate = hasStudentsField || hasBatchesField;

            // Allowlist mutable fields and validate non-negative numeric values
            const allowedFields = [
                'name', 'gradeLevel', 'section', 'roomNumber', 'capacity',
                'classTeacher', 'academicYear', 'enrollmentFee', 'monthlyFee',
            ] as const;
            const updatePayload: Record<string, unknown> = {};
            for (const field of allowedFields) {
                if (Object.prototype.hasOwnProperty.call(req.body || {}, field)) {
                    updatePayload[field] = req.body[field];
                }
            }
            for (const numField of ['capacity', 'enrollmentFee', 'monthlyFee'] as const) {
                if (updatePayload[numField] !== undefined && updatePayload[numField] !== null && updatePayload[numField] !== '') {
                    const numVal = Number(updatePayload[numField]);
                    if (!Number.isFinite(numVal) || numVal < 0) {
                        return res.status(400).json({ message: `${numField} must be a non-negative number` });
                    }
                    updatePayload[numField] = numVal;
                }
            }

            // Build canonical roster ONLY when roster fields were explicitly submitted (never wipe on metadata PATCH!)
            let finalStudentIds: string[] = [];
            if (hasRosterUpdate) {
                const studentIds = new Set<string>();
                const nextStudents = hasStudentsField
                    ? (Array.isArray(req.body.students) ? req.body.students : [])
                    : (oldClass.students || []);
                const nextBatches = hasBatchesField
                    ? (Array.isArray(req.body.batches) ? req.body.batches : [])
                    : (oldClass.batches || []);

                nextStudents.forEach((sid: any) => {
                    const idStr = sid?._id || sid;
                    if (idStr) studentIds.add(String(idStr));
                });
                nextBatches.forEach((batch: any) => {
                    batch?.students?.forEach((sid: any) => {
                        const idStr = sid?._id || sid;
                        if (idStr) studentIds.add(String(idStr));
                    });
                });

                finalStudentIds = Array.from(studentIds);
                updatePayload.students = finalStudentIds;
                if (hasBatchesField) updatePayload.batches = nextBatches;
            }

            let updatedClass: any;
            if (hasRosterUpdate) {
                const session = await mongoose.startSession();
                session.startTransaction();
                let committed = false;
                try {
                    // Enforce one-active-class invariant: pull newly assigned students out of any OTHER class rosters first
                    if (finalStudentIds.length > 0) {
                        await Class.updateMany(
                            { _id: { $ne: String(id) } },
                            { $pull: { students: { $in: finalStudentIds }, 'batches.$[].students': { $in: finalStudentIds } } },
                            { session }
                        );
                    }

                    updatedClass = await Class.findByIdAndUpdate(
                        id,
                        { $set: updatePayload },
                        { new: true, runValidators: true, session }
                    );
                    if (!updatedClass) {
                        await session.abortTransaction();
                        return res.status(404).json({ message: 'Class not found' });
                    }

                    // Unset currentClass for students removed from this class
                    await User.updateMany(
                        { currentClass: updatedClass._id, _id: { $nin: finalStudentIds } },
                        { $unset: { currentClass: '' } },
                        { session }
                    );

                    // Set currentClass for students currently in this class
                    if (finalStudentIds.length > 0) {
                        await User.updateMany(
                            { _id: { $in: finalStudentIds } },
                            { $set: { currentClass: updatedClass._id } },
                            { session }
                        );
                    }

                    await session.commitTransaction();
                    committed = true;
                } catch (txErr) {
                    if (!committed) {
                        await session.abortTransaction();
                    }
                    throw txErr;
                } finally {
                    session.endSession();
                }
            } else {
                updatedClass = await Class.findByIdAndUpdate(id, { $set: updatePayload }, { new: true, runValidators: true });
                if (!updatedClass) return res.status(404).json({ message: 'Class not found' });
            }

            if (
                updatedClass.classTeacher &&
                String(oldClass.classTeacher || '') !== String(updatedClass.classTeacher)
            ) {
                try {
                    const baseUrl = getRequestBaseUrl(req);
                    await NotificationService.send({
                        recipient: updatedClass.classTeacher as any,
                        type: 'ACADEMIC',
                        title: 'Assigned as Class Teacher',
                        content: `You have been assigned as the class teacher for ${updatedClass.name}.`,
                        data: { title: updatedClass.name, className: updatedClass.name, baseUrl },
                        priority: 'high',
                    });
                } catch (err) {
                    console.error('[Admin] Class teacher update notification error:', err);
                }
            }

            res.status(200).json({ message: 'Class updated', class: updatedClass });
        } catch (error) {
            console.error('[Admin] Update class error:', error);
            res.status(500).json({ message: 'Internal server error' });
        }
    },
    delete: async (req: Request, res: Response) => {
        try {
            const id = String(req.params.id || '');
            if (!mongoose.Types.ObjectId.isValid(id)) {
                return res.status(400).json({ message: 'Invalid class ID' });
            }
            const session = await mongoose.startSession();
            session.startTransaction();
            let committed = false;

            try {
                const existing = await Class.findById(id).select('_id name').session(session);
                if (!existing) {
                    await session.abortTransaction();
                    return res.status(404).json({ message: 'Class not found' });
                }

                const [
                    hasAttendance,
                    hasAssignments,
                    hasExams,
                    hasMaterials,
                    hasActivityTime,
                    hasEnrollmentHistory,
                    hasNotices,
                    hasChatGroups,
                ] = await Promise.all([
                    Attendance.exists({ class: id }).session(session),
                    Assignment.exists({ class: id }).session(session),
                    Exam.exists({ class: id }).session(session),
                    Material.exists({ class: id }).session(session),
                    ActivityTime.exists({ targetType: 'class', targetId: id }).session(session),
                    EnrollmentRequest.exists({ targetType: 'Class', targetId: id, status: { $ne: 'pending' } }).session(session),
                    Notice.exists({ targetClass: id }).session(session),
                    ChatGroup.exists({ 'classBatch.classId': id }).session(session),
                ]);
                if (
                    hasAttendance ||
                    hasAssignments ||
                    hasExams ||
                    hasMaterials ||
                    hasActivityTime ||
                    hasEnrollmentHistory ||
                    hasNotices ||
                    hasChatGroups
                ) {
                    await session.abortTransaction();
                    return res.status(409).json({
                        message: `Cannot delete class "${existing.name}" because linked attendance, assignments, exams, materials, activity logs, notices, chat groups, or enrollment history exist. Reassign or archive records first.`,
                    });
                }

                // Clean dependent references BEFORE deleting the class document
                await User.updateMany({ currentClass: id }, { $unset: { currentClass: '' } }, { session });
                await EnrollmentRequest.updateMany(
                    { targetType: 'Class', targetId: id, status: 'pending' },
                    { $set: { status: 'cancelled' } },
                    { session }
                );
                await Class.findByIdAndDelete(id, { session });

                await session.commitTransaction();
                committed = true;
                res.status(200).json({ message: 'Class deleted' });
            } catch (txErr) {
                if (!committed) {
                    await session.abortTransaction();
                }
                throw txErr;
            } finally {
                session.endSession();
            }
        } catch (error) {
            res.status(500).json({ message: 'Internal server error' });
        }
    }
};

export const crudCourses = {
    getAll: async (req: Request, res: Response) => {
        const limit = parseAdminLimit(req.query.limit, 200, 500);
        const courses = await Course.find()
            .populate('teacher', 'name')
            .populate('department', 'name')
            .populate('batches.students', 'name email')
            .limit(limit);
        res.status(200).json({ courses });
    },
    create: async (req: Request, res: Response) => {
        try {
            const parsedDates = parseCourseScheduleDates(req.body?.startDate, req.body?.endDate);
            if (!parsedDates.ok) {
                return res.status(400).json({ message: parsedDates.message });
            }
            const parsedDays = parseCourseScheduleDays(req.body?.scheduleDays);
            if (!parsedDays.ok) {
                return res.status(400).json({ message: parsedDays.message });
            }

            const createPayload: Record<string, unknown> = { ...(req.body || {}) };
            if (parsedDates.startDate instanceof Date) createPayload.startDate = parsedDates.startDate;
            else delete createPayload.startDate;
            if (parsedDates.endDate instanceof Date) createPayload.endDate = parsedDates.endDate;
            else delete createPayload.endDate;
            if (parsedDays.value) createPayload.scheduleDays = parsedDays.value;
            else delete createPayload.scheduleDays;

            const course = await Course.create(createPayload);
            if (course.teacher) {
                try {
                    const baseUrl = getRequestBaseUrl(req);
                    await NotificationService.send({
                        recipient: course.teacher as any,
                        type: 'ACADEMIC',
                        title: 'Assigned as Course Instructor',
                        content: `You have been assigned to teach the course "${course.title}".`,
                        data: { title: course.title, course: course.title, baseUrl },
                        priority: 'high',
                    });
                } catch (err) {
                    console.error('[Admin] Course teacher notification error:', err);
                }
            }
            res.status(201).json({ message: 'Course created', course });
        } catch (error: any) {
            if (error?.code === 11000) {
                return res.status(409).json({ message: 'A course with this code already exists' });
            }
            res.status(500).json({ message: 'Internal server error' });
        }
    },
    update: async (req: Request, res: Response) => {
        try {
            const { id } = req.params;
            if (!mongoose.Types.ObjectId.isValid(String(id))) {
                return res.status(400).json({ message: 'Invalid course ID' });
            }
            const oldCourse = await Course.findById(id).select('teacher title startDate endDate');
            if (!oldCourse) return res.status(404).json({ message: 'Course not found' });

            const allowedFields = [
                'title', 'code', 'description', 'credits', 'department',
                'teacher', 'enrollmentFee', 'monthlyFee', 'enrolledStudents', 'batches',
            ] as const;
            const updatePayload: Record<string, unknown> = {};
            const unsetPayload: Record<string, ''> = {};

            for (const field of allowedFields) {
                if (Object.prototype.hasOwnProperty.call(req.body || {}, field)) {
                    updatePayload[field] = req.body[field];
                }
            }
            for (const numField of ['credits', 'enrollmentFee', 'monthlyFee'] as const) {
                if (updatePayload[numField] !== undefined && updatePayload[numField] !== null && updatePayload[numField] !== '') {
                    const numVal = Number(updatePayload[numField]);
                    if (!Number.isFinite(numVal) || numVal < 0) {
                        return res.status(400).json({ message: `${numField} must be a non-negative number` });
                    }
                    updatePayload[numField] = numVal;
                }
            }

            const hasStartField = Object.prototype.hasOwnProperty.call(req.body || {}, 'startDate');
            const hasEndField = Object.prototype.hasOwnProperty.call(req.body || {}, 'endDate');
            if (hasStartField || hasEndField) {
                const parsedDates = parseCourseScheduleDates(
                    hasStartField ? req.body.startDate : undefined,
                    hasEndField ? req.body.endDate : undefined,
                    { startDate: oldCourse.startDate, endDate: oldCourse.endDate }
                );
                if (!parsedDates.ok) {
                    return res.status(400).json({ message: parsedDates.message });
                }
                if (parsedDates.startDate instanceof Date) updatePayload.startDate = parsedDates.startDate;
                else if (parsedDates.startDate === null) unsetPayload.startDate = '';
                if (parsedDates.endDate instanceof Date) updatePayload.endDate = parsedDates.endDate;
                else if (parsedDates.endDate === null) unsetPayload.endDate = '';
            }

            if (Object.prototype.hasOwnProperty.call(req.body || {}, 'scheduleDays')) {
                const parsedDays = parseCourseScheduleDays(req.body.scheduleDays);
                if (!parsedDays.ok) {
                    return res.status(400).json({ message: parsedDays.message });
                }
                if (parsedDays.value) updatePayload.scheduleDays = parsedDays.value;
                else if (parsedDays.value === null) unsetPayload.scheduleDays = '';
            }

            const mongoUpdate: Record<string, unknown> = {};
            if (Object.keys(updatePayload).length > 0) mongoUpdate.$set = updatePayload;
            if (Object.keys(unsetPayload).length > 0) mongoUpdate.$unset = unsetPayload;

            const updated = await Course.findByIdAndUpdate(id, mongoUpdate, { new: true, runValidators: true });
            if (!updated) return res.status(404).json({ message: 'Course not found' });

            if (updated.teacher && String(oldCourse.teacher || '') !== String(updated.teacher)) {
                try {
                    const baseUrl = getRequestBaseUrl(req);
                    await NotificationService.send({
                        recipient: updated.teacher as any,
                        type: 'ACADEMIC',
                        title: 'Assigned as Course Instructor',
                        content: `You have been assigned to teach the course "${updated.title}".`,
                        data: { title: updated.title, course: updated.title, baseUrl },
                        priority: 'high',
                    });
                } catch (err) {
                    console.error('[Admin] Course teacher update notification error:', err);
                }
            }
            res.status(200).json({ message: 'Course updated', course: updated });
        } catch (error) {
            res.status(500).json({ message: 'Internal server error' });
        }
    },
    delete: async (req: Request, res: Response) => {
        try {
            const id = String(req.params.id || '');
            if (!mongoose.Types.ObjectId.isValid(id)) {
                return res.status(400).json({ message: 'Invalid course ID' });
            }
            const session = await mongoose.startSession();
            session.startTransaction();
            let committed = false;

            try {
                const existing = await Course.findById(id).select('_id title').session(session);
                if (!existing) {
                    await session.abortTransaction();
                    return res.status(404).json({ message: 'Course not found' });
                }

                const [hasAttendance, hasAssignments, hasExams, hasQuizzes, hasMaterials, hasActivityTime, hasEnrollmentHistory] = await Promise.all([
                    Attendance.exists({ course: id }).session(session),
                    Assignment.exists({ course: id }).session(session),
                    Exam.exists({ course: id }).session(session),
                    Quiz.exists({ course: id }).session(session),
                    Material.exists({ course: id }).session(session),
                    ActivityTime.exists({ targetType: 'course', targetId: id }).session(session),
                    EnrollmentRequest.exists({ targetType: 'Course', targetId: id, status: { $ne: 'pending' } }).session(session),
                ]);
                if (hasAttendance || hasAssignments || hasExams || hasQuizzes || hasMaterials || hasActivityTime || hasEnrollmentHistory) {
                    await session.abortTransaction();
                    return res.status(409).json({
                        message: `Cannot delete course "${existing.title}" because linked attendance, assignments, quizzes, exams, materials, activity logs, or enrollment history exist.`,
                    });
                }

                // Clean pending enrollment requests BEFORE deleting the course document
                await EnrollmentRequest.updateMany(
                    { targetType: 'Course', targetId: id, status: 'pending' },
                    { $set: { status: 'cancelled' } },
                    { session }
                );
                await Course.findByIdAndDelete(id, { session });

                await session.commitTransaction();
                committed = true;
                res.status(200).json({ message: 'Course deleted' });
            } catch (txErr) {
                if (!committed) {
                    await session.abortTransaction();
                }
                throw txErr;
            } finally {
                session.endSession();
            }
        } catch (error) {
            res.status(500).json({ message: 'Internal server error' });
        }
    }
};

export const updateCourseBatches = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { batches } = req.body;
        const updatedCourse = await Course.findByIdAndUpdate(id, { batches }, { new: true })
            .populate('teacher', 'name')
            .populate('department', 'name')
            .populate('batches.students', 'name email');
        
        if (!updatedCourse) return res.status(404).json({ message: 'Course not found' });

        res.status(200).json({ message: 'Batches updated', course: updatedCourse });
    } catch (error) {
        console.error('[Admin Controller] updateCourseBatches error:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const crudDepartments = {
    getAll: async (req: Request, res: Response) => {
        try {
            const limit = parseAdminLimit(req.query.limit, 200, 500);
            const departments = await Department.find().populate('headOfDepartment', 'name').sort({ name: 1 }).limit(limit);
            res.status(200).json({ departments });
        } catch (error) {
            res.status(500).json({ message: 'Internal server error' });
        }
    },
    create: async (req: Request, res: Response) => {
        try {
            const department = await Department.create(req.body);
            
            // Sync HOD user record
            if (department.headOfDepartment) {
                await User.findByIdAndUpdate(department.headOfDepartment, { department: department._id });
                try {
                    const baseUrl = getRequestBaseUrl(req);
                    await NotificationService.send({
                        recipient: department.headOfDepartment as any,
                        type: 'SYSTEM',
                        title: 'Appointed Head of Department',
                        content: `You have been appointed as the Head of Department for ${department.name}.`,
                        data: { departmentId: department._id, baseUrl },
                        priority: 'high',
                    });
                } catch (err) {
                    console.error('[Admin] HOD notification error:', err);
                }
            }

            res.status(201).json({ message: 'Department created successfully', department });
        } catch (error: any) {
            if (error.code === 11000) return res.status(400).json({ message: 'Department name or code already exists' });
            res.status(500).json({ message: 'Internal server error' });
        }
    },
    update: async (req: Request, res: Response) => {
        try {
            const { id } = req.params;
            const oldDept = await Department.findById(id);
            const updated = await Department.findByIdAndUpdate(id, req.body, { new: true });
            if (!updated) return res.status(404).json({ message: 'Department not found' });

            // Sync HOD user records if changed
            if (req.body.headOfDepartment && String(oldDept?.headOfDepartment) !== String(req.body.headOfDepartment)) {
                if (oldDept?.headOfDepartment) {
                    await User.findByIdAndUpdate(oldDept.headOfDepartment, { $unset: { department: "" } });
                }
                await User.findByIdAndUpdate(req.body.headOfDepartment, { department: updated._id });
                try {
                    const baseUrl = getRequestBaseUrl(req);
                    await NotificationService.send({
                        recipient: req.body.headOfDepartment as any,
                        type: 'SYSTEM',
                        title: 'Appointed Head of Department',
                        content: `You have been appointed as the Head of Department for ${updated.name}.`,
                        data: { departmentId: updated._id, baseUrl },
                        priority: 'high',
                    });
                } catch (err) {
                    console.error('[Admin] HOD update notification error:', err);
                }
            }

            res.status(200).json({ message: 'Department updated successfully', department: updated });
        } catch (error) {
            res.status(500).json({ message: 'Internal server error' });
        }
    },
    delete: async (req: Request, res: Response) => {
        try {
            const { id } = req.params;
            const dept = await Department.findById(id);
            if (dept?.headOfDepartment) {
                await User.findByIdAndUpdate(dept.headOfDepartment, { $unset: { department: "" } });
            }
            await Department.findByIdAndDelete(id);
            res.status(200).json({ message: 'Department deleted successfully' });
        } catch (error) {
            res.status(500).json({ message: 'Internal server error' });
        }
    }
};

/**
 * ADMIN - ATTENDANCE MANAGEMENT
 */
export const updateClassBatches = async (req: Request, res: Response) => {
    try {
        const id = String(req.params.id || '');
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: 'Invalid class ID' });
        }
        const { batches } = req.body;
        if (!Array.isArray(batches)) {
            return res.status(400).json({ message: 'Batches must be an array' });
        }

        const existingClass = await Class.findById(id).select('students batches');
        if (!existingClass) return res.status(404).json({ message: 'Class not found' });

        // Converge flat students list and batch students into one canonical membership set
        // Preserve unbatched students while honoring explicit removals from previous batches.
        const previouslyBatchedIds = new Set<string>();
        (existingClass.batches || []).forEach((batch: any) => {
            (batch?.students || []).forEach((sid: any) => {
                const idStr = sid?._id || sid;
                if (idStr) previouslyBatchedIds.add(String(idStr));
            });
        });

        const nextBatchedIds = new Set<string>();
        batches.forEach((batch: any) => {
            batch?.students?.forEach((sid: any) => {
                const idStr = sid?._id || sid;
                if (idStr) nextBatchedIds.add(String(idStr));
            });
        });

        const studentIds = new Set<string>(nextBatchedIds);
        if (existingClass.students) {
            existingClass.students.forEach((sid) => {
                const sStr = String(sid);
                if (!previouslyBatchedIds.has(sStr)) {
                    studentIds.add(sStr);
                }
            });
        }

        const finalStudentIds = Array.from(studentIds);

        const session = await mongoose.startSession();
        session.startTransaction();
        let committed = false;
        let updatedClass: any;

        try {
            // Enforce one-active-class invariant: pull moved students out of any OTHER class rosters first
            if (finalStudentIds.length > 0) {
                await Class.updateMany(
                    { _id: { $ne: id } },
                    { $pull: { students: { $in: finalStudentIds }, 'batches.$[].students': { $in: finalStudentIds } } },
                    { session }
                );
            }

            updatedClass = await Class.findByIdAndUpdate(
                id,
                { $set: { batches, students: finalStudentIds } },
                { new: true, runValidators: true, session }
            )
                .populate('classTeacher', 'name')
                .populate('batches.students', 'name email');

            if (!updatedClass) {
                await session.abortTransaction();
                return res.status(404).json({ message: 'Class not found' });
            }

            // 1. Unset currentClass for students who are no longer in any part of this class
            await User.updateMany(
                { currentClass: updatedClass._id, _id: { $nin: finalStudentIds } },
                { $unset: { currentClass: '' } },
                { session }
            );

            // 2. Set currentClass for students who are in this class
            if (finalStudentIds.length > 0) {
                await User.updateMany(
                    { _id: { $in: finalStudentIds } },
                    { $set: { currentClass: updatedClass._id } },
                    { session }
                );
            }

            await session.commitTransaction();
            committed = true;
        } catch (txErr) {
            if (!committed) {
                await session.abortTransaction();
            }
            throw txErr;
        } finally {
            session.endSession();
        }

        res.status(200).json({ message: 'Batches updated', class: updatedClass });
    } catch (error) {
        console.error('[Admin Controller] updateClassBatches error:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getSystemAttendance = async (req: Request, res: Response) => {
    try {
        const { role, date } = req.query;
        const limit = parseAdminLimit(req.query.limit, 250, 500);
        const queryDate = date ? new Date(date as string) : new Date();
        queryDate.setHours(0, 0, 0, 0);

        // Find users of specific role
        const users = await User.find(role ? { role: role as any } : {}).select('_id');
        const userIds = users.map(u => u._id);

        const records = await Attendance.find({
            student: { $in: userIds },
            date: {
                $gte: queryDate,
                $lt: new Date(queryDate.getTime() + 24 * 60 * 60 * 1000)
            }
        })
        .populate('student', 'name role email studentId')
        .populate('class', 'name')
        .populate('course', 'title')
        .populate('recordedBy', 'name')
        .limit(limit);

        res.status(200).json({ records });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const manualRecordAttendance = async (req: Request, res: Response) => {
    try {
        const { userId, status, checkIn, checkOut, remarks, classId, courseId, batchId, date } = req.body || {};

        if (!mongoose.Types.ObjectId.isValid(String(userId))) {
            return res.status(400).json({ message: 'Valid userId is required' });
        }
        if (!status || !VALID_ATTENDANCE_STATUSES.has(String(status))) {
            return res.status(400).json({ message: 'Valid attendance status (present, absent, late, excused) is required' });
        }
        if (classId && !mongoose.Types.ObjectId.isValid(String(classId))) {
            return res.status(400).json({ message: 'Invalid classId' });
        }
        if (courseId && !mongoose.Types.ObjectId.isValid(String(courseId))) {
            return res.status(400).json({ message: 'Invalid courseId' });
        }
        if (batchId && !mongoose.Types.ObjectId.isValid(String(batchId))) {
            return res.status(400).json({ message: 'Invalid batchId' });
        }

        if (batchId && !classId && !courseId) {
            return res.status(400).json({ message: 'batchId requires either classId or courseId' });
        }

        const targetUser = await User.findById(userId).select('name parent role currentClass');
        if (!targetUser) {
            return res.status(404).json({ message: 'User not found' });
        }
        if (targetUser.role !== 'student' && targetUser.role !== 'teacher') {
            return res.status(400).json({
                message: `Attendance can only be recorded for students or teachers (received role: ${targetUser.role})`,
            });
        }

        const normalizedUserId = String(userId);

        // Validate class/course existence, user membership/assignment, and batch ownership/membership when supplied
        if (classId) {
            const cls = await Class.findById(classId).select('classTeacher students batches');
            if (!cls) return res.status(404).json({ message: 'Class not found' });

            if (targetUser.role === 'student') {
                const classMemberIds = new Set<string>();
                cls.students?.forEach((sid: any) => classMemberIds.add(String(sid)));
                cls.batches?.forEach((b: any) => b.students?.forEach((sid: any) => classMemberIds.add(String(sid))));
                const isMember =
                    classMemberIds.has(normalizedUserId) ||
                    (targetUser.currentClass && String(targetUser.currentClass) === String(classId));
                if (!isMember) {
                    return res.status(400).json({ message: 'Student is not enrolled in the specified class' });
                }
            } else if (String(cls.classTeacher || '') !== normalizedUserId) {
                return res.status(400).json({ message: 'Teacher is not assigned to the specified class' });
            }

            if (batchId) {
                const matchedBatch = (cls.batches || []).find((b: any) => String(b._id) === String(batchId));
                if (!matchedBatch) {
                    return res.status(400).json({ message: 'Specified batch does not belong to the selected class' });
                }
                if (targetUser.role === 'student') {
                    const inBatch = (matchedBatch.students || []).some((sid: any) => String(sid) === normalizedUserId);
                    if (!inBatch) {
                        return res.status(400).json({ message: 'Student is not a member of the specified class batch' });
                    }
                }
            }
        }

        if (courseId) {
            const crs = await Course.findById(courseId).select('teacher enrolledStudents batches');
            if (!crs) return res.status(404).json({ message: 'Course not found' });

            if (targetUser.role === 'student') {
                const courseMemberIds = new Set<string>();
                crs.enrolledStudents?.forEach((sid: any) => courseMemberIds.add(String(sid)));
                crs.batches?.forEach((b: any) => b.students?.forEach((sid: any) => courseMemberIds.add(String(sid))));
                if (!courseMemberIds.has(normalizedUserId)) {
                    return res.status(400).json({ message: 'Student is not enrolled in the specified course' });
                }
            } else if (String(crs.teacher || '') !== normalizedUserId) {
                return res.status(400).json({ message: 'Teacher is not assigned to the specified course' });
            }

            if (batchId && !classId) {
                const matchedBatch = (crs.batches || []).find((b: any) => String(b._id) === String(batchId));
                if (!matchedBatch) {
                    return res.status(400).json({ message: 'Specified batch does not belong to the selected course' });
                }
                if (targetUser.role === 'student') {
                    const inBatch = (matchedBatch.students || []).some((sid: any) => String(sid) === normalizedUserId);
                    if (!inBatch) {
                        return res.status(400).json({ message: 'Student is not a member of the specified course batch' });
                    }
                }
            }
        }

        const checkInDate = checkIn ? new Date(checkIn) : new Date();
        if (Number.isNaN(checkInDate.getTime())) {
            return res.status(400).json({ message: 'Invalid checkIn timestamp' });
        }
        const normalizedDate = date ? new Date(date) : new Date(checkInDate);
        if (Number.isNaN(normalizedDate.getTime())) {
            return res.status(400).json({ message: 'Invalid attendance date' });
        }
        normalizedDate.setHours(0, 0, 0, 0);

        let parsedCheckOut: Date | undefined;
        if (checkOut) {
            parsedCheckOut = new Date(checkOut);
            if (Number.isNaN(parsedCheckOut.getTime())) {
                return res.status(400).json({ message: 'Invalid checkOut timestamp' });
            }
        }

        // Preserve teacher/student attendance target consistency: auto-bind student's currentClass when no explicit target is passed
        const resolvedClassId = classId || (!courseId && targetUser.role === 'student' && targetUser.currentClass ? String(targetUser.currentClass) : undefined);

        const sessionFilter: Record<string, unknown> = {
            student: userId,
            date: normalizedDate,
        };
        if (resolvedClassId) sessionFilter.class = resolvedClassId;
        if (courseId) sessionFilter.course = courseId;
        if (batchId) sessionFilter.batch = batchId;

        const setPayload: Record<string, unknown> = {
            student: userId,
            status: String(status),
            checkIn: checkInDate,
            date: normalizedDate,
            recordedBy: (req as any).user.id,
        };
        if (resolvedClassId) setPayload.class = resolvedClassId;
        if (courseId) setPayload.course = courseId;
        if (batchId) setPayload.batch = batchId;
        if (typeof remarks === 'string') setPayload.remarks = remarks.trim();
        if (parsedCheckOut) setPayload.checkOut = parsedCheckOut;

        // Idempotent upsert keyed by session (prevents duplicate attendance entries on retries)
        const record = await Attendance.findOneAndUpdate(
            sessionFilter,
            { $set: setPayload },
            { upsert: true, new: true, runValidators: true }
        );

        // Notify Student & Linked Parent of Absence or Late arrival (Vercel-safe awaited)
        if (status === 'absent' || status === 'late') {
            try {
                const student = targetUser;
                const baseUrl = getRequestBaseUrl(req);
                const statusLabel = status === 'late' ? 'Late' : 'Absent';
                const dateIso = normalizedDate.toISOString();

                if (student) {
                    const tasks: Promise<unknown>[] = [
                        NotificationService.send({
                            recipient: student._id as any,
                            type: 'ACADEMIC',
                            title: `Attendance Alert: Marked ${statusLabel}`,
                            content: `You were marked ${statusLabel.toLowerCase()} on ${new Date(dateIso).toLocaleDateString()}.`,
                            data: {
                                template: 'attendance',
                                status,
                                studentName: student.name,
                                date: dateIso,
                                remarks,
                                isParent: false,
                                baseUrl,
                            },
                            priority: status === 'absent' ? 'high' : 'medium',
                        }),
                    ];

                    if (student.parent) {
                        tasks.push(
                            NotificationService.send({
                                recipient: student.parent as any,
                                type: 'ACADEMIC',
                                title: `Child Attendance Alert: ${student.name} (${statusLabel})`,
                                content: `Your child ${student.name} was marked ${statusLabel.toLowerCase()} on ${new Date(dateIso).toLocaleDateString()}.`,
                                data: {
                                    template: 'attendance',
                                    status,
                                    childName: student.name,
                                    date: dateIso,
                                    remarks,
                                    isParent: true,
                                    baseUrl,
                                },
                                priority: status === 'absent' ? 'high' : 'medium',
                            })
                        );
                    }

                    await Promise.allSettled(tasks);
                }
            } catch (err) {
                console.error('[Admin Controller] manualRecordAttendance notification error:', err);
            }
        }

        res.status(201).json({ message: 'Attendance recorded', record });
    } catch (error) {
        console.error('[Admin Controller] manualRecordAttendance error:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const updateAttendance = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(String(id))) {
            return res.status(400).json({ message: 'Invalid attendance ID' });
        }

        const { status, checkIn, checkOut, remarks } = req.body || {};
        const allowedUpdate: Record<string, unknown> = {};
        if (status !== undefined) {
            if (!VALID_ATTENDANCE_STATUSES.has(String(status))) {
                return res.status(400).json({ message: 'Invalid attendance status' });
            }
            allowedUpdate.status = String(status);
        }
        if (checkIn !== undefined) {
            const parsed = new Date(checkIn);
            if (Number.isNaN(parsed.getTime())) return res.status(400).json({ message: 'Invalid checkIn timestamp' });
            allowedUpdate.checkIn = parsed;
        }
        if (checkOut !== undefined) {
            const parsed = new Date(checkOut);
            if (Number.isNaN(parsed.getTime())) return res.status(400).json({ message: 'Invalid checkOut timestamp' });
            allowedUpdate.checkOut = parsed;
        }
        if (typeof remarks === 'string') {
            allowedUpdate.remarks = remarks.trim();
        }

        const previous = await Attendance.findById(id).select('status student date');
        const updated = await Attendance.findByIdAndUpdate(
            id,
            { $set: allowedUpdate },
            { new: true, runValidators: true }
        );
        if (!updated) return res.status(404).json({ message: 'Attendance record not found' });

        if (
            (updated.status === 'absent' || updated.status === 'late') &&
            previous?.status !== updated.status &&
            updated.student
        ) {
            try {
                const student = await User.findById(updated.student).select('name parent');
                const baseUrl = getRequestBaseUrl(req);
                const statusLabel = updated.status === 'late' ? 'Late' : 'Absent';
                const dateIso = (updated.date || new Date()).toISOString();

                if (student) {
                    const tasks: Promise<unknown>[] = [
                        NotificationService.send({
                            recipient: student._id as any,
                            type: 'ACADEMIC',
                            title: `Attendance Updated: Marked ${statusLabel}`,
                            content: `Your attendance for ${new Date(dateIso).toLocaleDateString()} was updated to ${statusLabel.toLowerCase()}.`,
                            data: {
                                template: 'attendance',
                                status: updated.status,
                                studentName: student.name,
                                date: dateIso,
                                remarks: updated.remarks,
                                isParent: false,
                                baseUrl,
                            },
                            priority: 'high',
                        }),
                    ];
                    if (student.parent) {
                        tasks.push(
                            NotificationService.send({
                                recipient: student.parent as any,
                                type: 'ACADEMIC',
                                title: `Child Attendance Updated: ${student.name} (${statusLabel})`,
                                content: `Attendance for ${student.name} on ${new Date(dateIso).toLocaleDateString()} was updated to ${statusLabel.toLowerCase()}.`,
                                data: {
                                    template: 'attendance',
                                    status: updated.status,
                                    childName: student.name,
                                    date: dateIso,
                                    remarks: updated.remarks,
                                    isParent: true,
                                    baseUrl,
                                },
                                priority: 'high',
                            })
                        );
                    }
                    await Promise.allSettled(tasks);
                }
            } catch (notifyErr) {
                console.error('[Admin Controller] updateAttendance notification error:', notifyErr);
            }
        }

        res.status(200).json({ message: 'Attendance updated successfully', record: updated });
    } catch (error) {
        console.error('[Admin Controller] updateAttendance error:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * ADMIN - FINANCIAL MANAGEMENT
 */

export const getPendingFees = async (req: Request, res: Response) => {
    try {
        const limit = parseAdminLimit(req.query.limit, 250, 500);
        const now = new Date();
        const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

        const remainingBalanceExpr = {
            $max: [0, { $subtract: ['$amount', { $ifNull: ['$paidAmount', 0] }] }],
        };

        const [pending, pendingSummaryAgg, paidThisMonthAgg] = await Promise.all([
            Fee.find({ status: { $ne: 'paid' } })
                .populate('student', 'name email')
                .sort({ dueDate: 1 })
                .limit(limit),
            Fee.aggregate([
                { $match: { status: { $ne: 'paid' } } },
                {
                    $group: {
                        _id: null,
                        totalPending: { $sum: remainingBalanceExpr },
                        totalFaceAmount: { $sum: '$amount' },
                        totalCount: { $sum: 1 },
                        unpaidCount: {
                            $sum: { $cond: [{ $ne: ['$status', 'partially_paid'] }, 1, 0] },
                        },
                        partiallyPaidCount: {
                            $sum: { $cond: [{ $eq: ['$status', 'partially_paid'] }, 1, 0] },
                        },
                        partiallyPaidFaceTotal: {
                            $sum: { $cond: [{ $eq: ['$status', 'partially_paid'] }, '$amount', 0] },
                        },
                        partiallyPaidRecordedPaidTotal: {
                            $sum: {
                                $cond: [
                                    { $eq: ['$status', 'partially_paid'] },
                                    { $ifNull: ['$paidAmount', 0] },
                                    0,
                                ],
                            },
                        },
                        partiallyPaidUnrecordedCount: {
                            $sum: {
                                $cond: [
                                    {
                                        $and: [
                                            { $eq: ['$status', 'partially_paid'] },
                                            { $lte: [{ $ifNull: ['$paidAmount', 0] }, 0] },
                                        ],
                                    },
                                    1,
                                    0,
                                ],
                            },
                        },
                        overdueCount: {
                            $sum: {
                                $cond: [
                                    {
                                        $or: [
                                            { $eq: ['$status', 'overdue'] },
                                            { $and: [{ $ne: ['$dueDate', null] }, { $lt: ['$dueDate', now] }] },
                                        ],
                                    },
                                    1,
                                    0,
                                ],
                            },
                        },
                        totalOverdue: {
                            $sum: {
                                $cond: [
                                    {
                                        $or: [
                                            { $eq: ['$status', 'overdue'] },
                                            { $and: [{ $ne: ['$dueDate', null] }, { $lt: ['$dueDate', now] }] },
                                        ],
                                    },
                                    remainingBalanceExpr,
                                    0,
                                ],
                            },
                        },
                    },
                },
            ]),
            Fee.aggregate([
                { $match: { status: 'paid', paidDate: { $gte: monthStart } } },
                { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } },
            ]),
        ]);

        const aggRow = pendingSummaryAgg?.[0] || {};
        const totalPending = Number(aggRow.totalPending || 0);
        const totalFaceAmount = Number(aggRow.totalFaceAmount || 0);
        const totalOverdue = Number(aggRow.totalOverdue || 0);
        const overdueCount = Number(aggRow.overdueCount || 0);
        const unpaidCount = Number(aggRow.unpaidCount || 0);
        const partiallyPaidCount = Number(aggRow.partiallyPaidCount || 0);
        const partiallyPaidFaceTotal = Number(aggRow.partiallyPaidFaceTotal || 0);
        const partiallyPaidRecordedPaidTotal = Number(aggRow.partiallyPaidRecordedPaidTotal || 0);
        const partiallyPaidUnrecordedCount = Number(aggRow.partiallyPaidUnrecordedCount || 0);
        const totalPendingCount = Number(aggRow.totalCount || 0);
        const collectedThisMonth = Number(paidThisMonthAgg?.[0]?.total || 0);

        res.status(200).json({
            pending,
            summary: {
                totalPending,
                totalFaceAmount,
                totalOverdue,
                overdueCount,
                collectedThisMonth,
                unpaidCount,
                partiallyPaidCount,
                partiallyPaidFaceTotal,
                partiallyPaidRecordedPaidTotal,
                partiallyPaidUnrecordedCount,
                hasEstimatedPartialBalances: partiallyPaidUnrecordedCount > 0,
                totalPendingCount,
                truncated: totalPendingCount > pending.length,
            },
        });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const generateFeeVoucher = async (req: Request, res: Response) => {
    try {
        const { studentId, classId, courseId, amount, type, dueDate, remarks } = req.body || {};
        const baseUrl = getRequestBaseUrl(req);

        const parsedAmount = Number(amount);
        if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
            return res.status(400).json({ message: 'Fee amount must be a positive number' });
        }
        const trimmedType = typeof type === 'string' ? type.trim() : '';
        if (!trimmedType) {
            return res.status(400).json({ message: 'Fee type/description is required' });
        }
        const parsedDueDate = dueDate ? new Date(dueDate) : null;
        if (!parsedDueDate || Number.isNaN(parsedDueDate.getTime())) {
            return res.status(400).json({ message: 'A valid dueDate is required' });
        }

        // Billing-period bounds (calendar month of dueDate) to prevent duplicate period billing
        const periodStart = new Date(parsedDueDate.getFullYear(), parsedDueDate.getMonth(), 1);
        const periodEnd = new Date(parsedDueDate.getFullYear(), parsedDueDate.getMonth() + 1, 1);

        if (!studentId) {
            let targetFilter: Record<string, unknown> = { role: 'student', status: 'active' };
            if (classId) {
                if (!mongoose.Types.ObjectId.isValid(String(classId))) {
                    return res.status(400).json({ message: 'Invalid classId' });
                }
                const cls = await Class.findById(classId).select('students batches');
                if (!cls) return res.status(404).json({ message: 'Class not found' });
                const ids = new Set<string>();
                cls.students?.forEach((s) => ids.add(String(s)));
                cls.batches?.forEach((b) => b.students?.forEach((s) => ids.add(String(s))));
                targetFilter = { _id: { $in: Array.from(ids) }, role: 'student', status: 'active' };
            } else if (courseId) {
                if (!mongoose.Types.ObjectId.isValid(String(courseId))) {
                    return res.status(400).json({ message: 'Invalid courseId' });
                }
                const crs = await Course.findById(courseId).select('enrolledStudents batches');
                if (!crs) return res.status(404).json({ message: 'Course not found' });
                const ids = new Set<string>();
                crs.enrolledStudents?.forEach((s) => ids.add(String(s)));
                crs.batches?.forEach((b) => b.students?.forEach((s) => ids.add(String(s))));
                targetFilter = { _id: { $in: Array.from(ids) }, role: 'student', status: 'active' };
            }

            const students = await User.find(targetFilter).select('_id name parent');
            if (students.length === 0) {
                return res.status(400).json({ message: 'No active students found in the selected cohort' });
            }

            // Atomic per-student period upsert avoids read-before-write races within bulk generation
            const trimmedRemarks = typeof remarks === 'string' && remarks.trim() ? remarks.trim() : undefined;
            const operations = students.map((s) => {
                const insertDoc: Record<string, unknown> = {
                    student: s._id,
                    amount: parsedAmount,
                    type: trimmedType,
                    dueDate: parsedDueDate,
                    status: 'unpaid',
                };
                if (trimmedRemarks) insertDoc.remarks = trimmedRemarks;
                return {
                    updateOne: {
                        filter: {
                            student: s._id,
                            type: trimmedType,
                            dueDate: { $gte: periodStart, $lt: periodEnd },
                        },
                        update: { $setOnInsert: insertDoc },
                        upsert: true,
                    },
                };
            });

            const bulkResult: any = await Fee.bulkWrite(operations, { ordered: false });
            const upsertedIndices = new Set<number>(
                Object.keys(bulkResult?.upsertedIds || {}).map((idx) => Number(idx))
            );
            const newlyBilledStudents = students.filter((_s, idx) => upsertedIndices.has(idx));

            if (newlyBilledStudents.length === 0) {
                return res.status(409).json({
                    message: `All ${students.length} student(s) already have a "${trimmedType}" voucher for this billing period`,
                });
            }

            const parentIds = newlyBilledStudents
                .map((s) => s.parent)
                .filter((pid): pid is NonNullable<typeof pid> => Boolean(pid));

            await Promise.allSettled([
                NotificationService.sendToMany({
                    recipientIds: newlyBilledStudents.map((s) => s._id as mongoose.Types.ObjectId),
                    type: 'FEE',
                    title: 'New Fee Voucher Generated',
                    content: `A new fee voucher for ${trimmedType} (PKR ${parsedAmount}) has been generated. Due date: ${parsedDueDate.toLocaleDateString()}.`,
                    data: { description: trimmedType, amount: parsedAmount, dueDate: parsedDueDate, remarks, status: 'unpaid', isParent: false, baseUrl },
                    priority: 'high',
                    deliveryMode: 'individual',
                    baseUrl,
                }),
                parentIds.length > 0
                    ? NotificationService.sendToMany({
                        recipientIds: parentIds as mongoose.Types.ObjectId[],
                        type: 'FEE',
                        title: 'Child Fee Voucher Generated',
                        content: `A new fee voucher for ${trimmedType} (PKR ${parsedAmount}) has been generated for your child. Due date: ${parsedDueDate.toLocaleDateString()}.`,
                        data: { description: trimmedType, amount: parsedAmount, dueDate: parsedDueDate, remarks, status: 'unpaid', isParent: true, baseUrl },
                        priority: 'high',
                        deliveryMode: 'individual',
                        baseUrl,
                    })
                    : Promise.resolve(),
            ]);

            const skippedCount = students.length - newlyBilledStudents.length;
            return res.status(201).json({
                message: `Vouchers generated for ${newlyBilledStudents.length} student(s)${skippedCount ? ` (${skippedCount} already billed skipped)` : ''}`,
                createdCount: newlyBilledStudents.length,
                skippedCount,
            });
        }

        const normalizedStudentId = String(studentId);
        if (!mongoose.Types.ObjectId.isValid(normalizedStudentId)) {
            return res.status(400).json({ message: 'Invalid studentId' });
        }

        const student = await User.findById(normalizedStudentId).select('name parent role');
        if (!student) {
            return res.status(404).json({ message: 'Student not found' });
        }
        if (student.role !== 'student') {
            return res.status(400).json({ message: 'Fee vouchers can only be generated for student accounts' });
        }

        const feePayload: Record<string, unknown> = {
            student: normalizedStudentId,
            amount: parsedAmount,
            type: trimmedType,
            dueDate: parsedDueDate,
            status: 'unpaid',
        };
        if (typeof remarks === 'string' && remarks.trim()) feePayload.remarks = remarks.trim();

        // Atomic $setOnInsert upsert prevents read-before-write gaps (full DB concurrency guarantee also requires a unique index)
        const upsertResult: any = await Fee.findOneAndUpdate(
            {
                student: normalizedStudentId,
                type: trimmedType,
                dueDate: { $gte: periodStart, $lt: periodEnd },
            },
            { $setOnInsert: feePayload },
            { upsert: true, new: true, includeResultMetadata: true, runValidators: true }
        );

        if (upsertResult?.lastErrorObject?.updatedExisting) {
            return res.status(409).json({
                message: `A "${trimmedType}" voucher already exists for this student in the same billing month`,
            });
        }
        const fee = upsertResult?.value ?? upsertResult;

        const notifyTasks: Promise<unknown>[] = [
            NotificationService.send({
                recipient: new mongoose.Types.ObjectId(studentId) as any,
                type: 'FEE',
                title: 'New Fee Voucher Generated',
                content: `A new fee voucher for ${trimmedType} (PKR ${parsedAmount}) has been generated. Due date: ${parsedDueDate.toLocaleDateString()}`,
                data: { description: trimmedType, amount: parsedAmount, dueDate: parsedDueDate, remarks, status: 'unpaid', studentName: student?.name, isParent: false, baseUrl },
                priority: 'high'
            }),
        ];

        if (student?.parent) {
            notifyTasks.push(
                NotificationService.send({
                    recipient: student.parent as any,
                    type: 'FEE',
                    title: `Child Fee Voucher Generated: ${student.name}`,
                    content: `A new fee voucher for ${student.name} (${trimmedType} - PKR ${parsedAmount}) has been generated. Due date: ${parsedDueDate.toLocaleDateString()}`,
                    data: { description: trimmedType, amount: parsedAmount, dueDate: parsedDueDate, remarks, status: 'unpaid', studentName: student.name, isParent: true, baseUrl },
                    priority: 'high'
                })
            );
        }

        await Promise.allSettled(notifyTasks);

        res.status(201).json({ message: 'Voucher generated', fee });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const recordFeePayment = async (req: Request, res: Response) => {
    try {
        const id = String(req.params.id || '');
        if (!mongoose.Types.ObjectId.isValid(id)) {
            return res.status(400).json({ message: 'Invalid fee voucher ID' });
        }
        const { paymentMethod, transactionId, remarks, paymentAmount, paidAmount } = req.body || {};

        const existing = await Fee.findById(id).select('status amount paidAmount');
        if (!existing) return res.status(404).json({ message: 'Fee voucher not found' });
        if (existing.status === 'paid') {
            return res.status(409).json({ message: 'Fee voucher is already marked as paid' });
        }

        const faceAmount = Number(existing.amount || 0);
        const alreadyPaid = Math.max(0, Number(existing.paidAmount || 0));
        const remainingBefore = Math.max(0, faceAmount - alreadyPaid);
        if (remainingBefore <= 0) {
            return res.status(409).json({ message: 'Fee voucher has no remaining balance' });
        }

        // Cumulative installment semantics: paymentAmount (or legacy paidAmount param) is the installment paid in THIS payment.
        // Omitting it settles the entire remaining balance.
        const rawInstallment = paymentAmount !== undefined && paymentAmount !== null && paymentAmount !== ''
            ? paymentAmount
            : paidAmount;

        let installment = remainingBefore;
        if (rawInstallment !== undefined && rawInstallment !== null && rawInstallment !== '') {
            const parsedInstallment = Number(rawInstallment);
            if (!Number.isFinite(parsedInstallment) || parsedInstallment <= 0) {
                return res.status(400).json({
                    message: 'Payment amount must be greater than 0',
                });
            }
            if (parsedInstallment > remainingBefore) {
                return res.status(400).json({
                    message: `Payment amount (${parsedInstallment}) exceeds remaining balance (${remainingBefore})`,
                });
            }
            installment = parsedInstallment;
        }

        const newCumulativePaid = alreadyPaid + installment;
        const remainingAfter = Math.max(0, faceAmount - newCumulativePaid);
        const nextStatus: 'paid' | 'partially_paid' = remainingAfter === 0 ? 'paid' : 'partially_paid';

        const updateFields: Record<string, unknown> = {
            status: nextStatus,
            paidAmount: newCumulativePaid,
        };
        if (nextStatus === 'paid') {
            updateFields.paidDate = new Date();
        }
        if (paymentMethod && ['cash', 'card', 'online'].includes(paymentMethod)) {
            updateFields.paymentMethod = paymentMethod;
        }
        if (transactionId) updateFields.transactionId = String(transactionId).trim();
        if (remarks) updateFields.remarks = String(remarks).trim();

        // Optimistic-concurrency guard on current paidAmount + non-paid status prevents concurrent installment overwrites
        const concurrencyFilter: Record<string, unknown> = {
            _id: id,
            status: { $ne: 'paid' },
            ...(alreadyPaid === 0
                ? { $or: [{ paidAmount: 0 }, { paidAmount: { $exists: false } }, { paidAmount: null }] }
                : { paidAmount: alreadyPaid }),
        };

        const fee = await Fee.findOneAndUpdate(
            concurrencyFilter,
            { $set: updateFields },
            { new: true, runValidators: true }
        ).populate('student', 'name parent');

        if (!fee) {
            return res.status(409).json({
                message: 'Fee voucher payment state changed concurrently; please refresh and retry',
            });
        }

        const student = fee.student as any;
        const studentId = student?._id || fee.student;
        const studentName = student?.name || 'Student';
        const parentId = student?.parent;
        const baseUrl = getRequestBaseUrl(req);
        const isPartial = nextStatus === 'partially_paid';

        const receiptData = {
            description: fee.type,
            amount: installment,
            totalAmount: faceAmount,
            cumulativePaid: newCumulativePaid,
            remainingBalance: remainingAfter,
            status: nextStatus,
            paidDate: fee.paidDate || new Date(),
            paymentMethod: fee.paymentMethod || 'cash',
            transactionId: fee.transactionId,
            remarks: fee.remarks,
            studentName,
            baseUrl,
        };

        const studentTitle = isPartial ? 'Partial Fee Payment Receipt' : 'Fee Payment Receipt';
        const studentContent = isPartial
            ? `Partial payment of PKR ${installment} for ${fee.type} has been recorded (Total paid: PKR ${newCumulativePaid} / ${faceAmount}; Remaining balance: PKR ${remainingAfter}).`
            : `Payment of PKR ${installment} for ${fee.type} has been confirmed. Voucher settled in full (PKR ${faceAmount}).`;

        const parentTitle = isPartial
            ? `Partial Fee Payment Receipt — ${studentName}`
            : `Fee Payment Receipt — ${studentName}`;
        const parentContent = isPartial
            ? `Partial payment of PKR ${installment} for ${studentName} (${fee.type}) has been recorded (Total paid: PKR ${newCumulativePaid} / ${faceAmount}; Remaining balance: PKR ${remainingAfter}).`
            : `Payment of PKR ${installment} for ${studentName} (${fee.type}) has been confirmed. Voucher settled in full (PKR ${faceAmount}).`;

        const tasks: Promise<unknown>[] = [
            NotificationService.send({
                recipient: studentId,
                type: 'FEE',
                title: studentTitle,
                content: studentContent,
                data: { ...receiptData, isParent: false },
                priority: 'medium',
            }),
        ];

        if (parentId) {
            tasks.push(
                NotificationService.send({
                    recipient: parentId,
                    type: 'FEE',
                    title: parentTitle,
                    content: parentContent,
                    data: { ...receiptData, isParent: true },
                    priority: 'medium',
                })
            );
        }

        await Promise.allSettled(tasks);

        res.status(200).json({
            message: isPartial
                ? `Partial payment of PKR ${installment} recorded (Remaining: PKR ${remainingAfter})`
                : 'Payment recorded and receipt emailed',
            fee,
            paymentRecorded: installment,
            cumulativePaid: newCumulativePaid,
            remainingBalance: remainingAfter,
        });
    } catch (error) {
        console.error('[Admin Controller] recordFeePayment error:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const sendOverdueFeeAlerts = async (req: Request, res: Response) => {
    try {
        const { feeId } = req.body || {};
        const now = new Date();

        const query: Record<string, unknown> = feeId
            ? { _id: feeId, status: { $ne: 'paid' } }
            : { status: { $ne: 'paid' }, $or: [{ status: 'overdue' }, { dueDate: { $lt: now } }] };

        const overdueFees = await Fee.find(query).populate('student', 'name parent');
        if (overdueFees.length === 0) {
            return res.status(200).json({ message: 'No overdue fee vouchers found', alertedCount: 0 });
        }

        const baseUrl = getRequestBaseUrl(req);
        const tasks: Promise<unknown>[] = [];

        for (const fee of overdueFees) {
            const student = fee.student as any;
            const studentId = student?._id || fee.student;
            if (!studentId) continue;

            const studentName = student?.name || 'Student';
            const parentId = student?.parent;
            const alertData = {
                description: fee.type,
                amount: fee.amount,
                dueDate: fee.dueDate,
                status: 'overdue',
                studentName,
                remarks: fee.remarks,
                baseUrl,
            };

            tasks.push(
                NotificationService.send({
                    recipient: studentId,
                    type: 'FEE',
                    title: 'Overdue Fee Reminder',
                    content: `Your fee voucher for ${fee.type} (PKR ${fee.amount}) was due on ${new Date(fee.dueDate).toLocaleDateString()}.`,
                    data: { ...alertData, isParent: false },
                    priority: 'urgent',
                })
            );

            if (parentId) {
                tasks.push(
                    NotificationService.send({
                        recipient: parentId,
                        type: 'FEE',
                        title: `Overdue Fee Reminder — ${studentName}`,
                        content: `Fee voucher for ${studentName} (${fee.type} - PKR ${fee.amount}) was due on ${new Date(fee.dueDate).toLocaleDateString()}.`,
                        data: { ...alertData, isParent: true },
                        priority: 'urgent',
                    })
                );
            }
        }

        await Promise.allSettled(tasks);

        res.status(200).json({
            message: `Overdue alerts sent for ${overdueFees.length} voucher(s)`,
            alertedCount: overdueFees.length,
        });
    } catch (error) {
        console.error('[Admin Controller] sendOverdueFeeAlerts error:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * PARENT MANAGEMENT
 */
export const linkParentToStudents = async (req: Request, res: Response) => {
    try {
        const { parentId, studentIds } = req.body;
        
        const parent = await User.findById(parentId);
        if (!parent || parent.role !== 'parent') {
            return res.status(404).json({ message: 'Parent account not found' });
        }

        // Update all selected students
        const result = await User.updateMany(
            { _id: { $in: studentIds }, role: 'student' },
            { 
                parent: parent._id,
                parentName: parent.name,
                parentContact: parent.phoneNumber
            }
        );

        try {
            const linkedStudents = await User.find({ _id: { $in: studentIds }, role: 'student' }).select('_id name');
            const studentNames = linkedStudents.map((s) => s.name).join(', ');
            const baseUrl = getRequestBaseUrl(req);

            await Promise.allSettled([
                NotificationService.send({
                    recipient: parent._id as any,
                    type: 'SYSTEM',
                    title: 'Student Accounts Linked to Your Parent Profile',
                    content: `You have been linked as parent/guardian for: ${studentNames || 'selected student(s)'}. You will now receive attendance, academic, and fee alerts.`,
                    data: { studentIds, baseUrl },
                    priority: 'high',
                }),
                NotificationService.sendToMany({
                    recipientIds: linkedStudents.map((s) => s._id as mongoose.Types.ObjectId),
                    type: 'SYSTEM',
                    title: 'Parent Account Linked',
                    content: `${parent.name} has been linked as your parent/guardian on the MIFL portal.`,
                    data: { parentId: parent._id, baseUrl },
                    priority: 'medium',
                    deliveryMode: 'individual',
                    baseUrl,
                }),
            ]);
        } catch (notifyErr) {
            console.error('[Admin Controller] linkParentToStudents notification error:', notifyErr);
        }

        res.status(200).json({ 
            message: 'Students successfully linked to parent', 
            updatedCount: result.modifiedCount 
        });
    } catch (error) {
        console.error('[Admin Controller] linkParentToStudents error:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Curriculum & Oversight
 */
export const toggleCurriculumLock = async (req: Request, res: Response) => {
    try {
        const { type, id, isLocked } = req.body;
        let teacherId: any = null;
        let entityName = '';

        if (type === 'course') {
            const updated = await Course.findByIdAndUpdate(id, { curriculumLocked: isLocked }, { new: true }).select('title teacher');
            teacherId = updated?.teacher;
            entityName = updated?.title || 'your course';
        } else if (type === 'class') {
            const updated = await Class.findByIdAndUpdate(id, { classCurriculumLocked: isLocked }, { new: true }).select('name classTeacher');
            teacherId = updated?.classTeacher;
            entityName = updated?.name || 'your class';
        } else {
            return res.status(400).json({ message: 'Invalid entity type' });
        }

        if (teacherId) {
            try {
                const baseUrl = getRequestBaseUrl(req);
                const stateLabel = isLocked ? 'Locked' : 'Unlocked';
                await NotificationService.send({
                    recipient: teacherId,
                    type: 'ACADEMIC',
                    title: `Curriculum ${stateLabel}: ${entityName}`,
                    content: `An administrator has ${isLocked ? 'locked' : 'unlocked'} curriculum editing for ${entityName}.`,
                    data: { title: entityName, baseUrl },
                    priority: 'medium',
                });
            } catch (notifyErr) {
                console.error('[Admin Controller] toggleCurriculumLock notification error:', notifyErr);
            }
        }

        res.status(200).json({ message: `Curriculum ${isLocked ? 'locked' : 'unlocked'} successfully` });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * ADMIN - ENROLLMENT MANAGEMENT
 */
export const getEnrollmentRequests = async (req: Request, res: Response) => {
    try {
        const limit = parseAdminLimit(req.query.limit, 200, 500);
        const requests = await EnrollmentRequest.find({ status: 'pending' })
            .populate('student', 'name email studentId')
            .populate('targetId')
            .sort({ appliedAt: -1 })
            .limit(limit);
        
        console.log(chalk.blue(`[Admin] Fetched ${requests.length} pending enrollment requests.`));
        res.status(200).json({ requests });
    } catch (error: any) {
        console.error(chalk.red('[Admin Controller] getEnrollmentRequests error:'), error);
        res.status(500).json({ message: 'Internal server error', details: error.message });
    }
};

export const processEnrollmentRequest = async (req: any, res: Response) => {
    try {
        const { id } = req.params;
        const { status } = req.body; // strictly 'approved' or 'denied'

        if (!mongoose.Types.ObjectId.isValid(String(id))) {
            return res.status(400).json({ message: 'Invalid enrollment request ID' });
        }
        if (status !== 'approved' && status !== 'denied') {
            return res.status(400).json({ message: 'Status must be either "approved" or "denied"' });
        }

        const existingRequest = await EnrollmentRequest.findById(id);
        if (!existingRequest) return res.status(404).json({ message: 'Request not found' });

        if (existingRequest.status !== 'pending') {
            return res.status(409).json({
                message: `Enrollment request has already been ${existingRequest.status} and cannot be modified`,
            });
        }

        // Revalidate target existence, capacity, course batch, and one-active-class invariant BEFORE claiming approval
        let resolvedCourseBatch: { _id: mongoose.Types.ObjectId; name: string } | null = null;
        if (status === 'approved') {
            if (existingRequest.targetType === 'Class') {
                const [targetClass, studentRecord] = await Promise.all([
                    Class.findById(existingRequest.targetId).select('name capacity students batches classTeacher'),
                    User.findById(existingRequest.student).select('name currentClass'),
                ]);

                if (!targetClass) {
                    return res.status(404).json({ message: 'Target class no longer exists' });
                }
                if (!studentRecord) {
                    return res.status(404).json({ message: 'Applicant student no longer exists' });
                }
                if (
                    studentRecord.currentClass &&
                    String(studentRecord.currentClass) !== String(existingRequest.targetId)
                ) {
                    return res.status(409).json({
                        message: 'Student is already enrolled in another active class',
                    });
                }

                const memberIds = new Set<string>();
                targetClass.students?.forEach((sid: any) => memberIds.add(String(sid)));
                targetClass.batches?.forEach((b: any) => b.students?.forEach((sid: any) => memberIds.add(String(sid))));

                const alreadyInClass = memberIds.has(String(existingRequest.student));
                if (
                    !alreadyInClass &&
                    typeof targetClass.capacity === 'number' &&
                    targetClass.capacity > 0 &&
                    memberIds.size >= targetClass.capacity
                ) {
                    return res.status(409).json({
                        message: `Class "${targetClass.name}" has reached maximum capacity (${targetClass.capacity})`,
                    });
                }
            } else {
                const effectiveBatchId = existingRequest.batchId || req.body?.batchId;
                if (!effectiveBatchId) {
                    return res.status(400).json({
                        message: 'A course batch is required to approve course enrollment. Course-only enrollment is not allowed.',
                    });
                }
                if (!mongoose.Types.ObjectId.isValid(String(effectiveBatchId))) {
                    return res.status(400).json({ message: 'Invalid course batch ID' });
                }

                const targetCourse = await Course.findById(existingRequest.targetId).select('title teacher batches');
                if (!targetCourse) {
                    return res.status(404).json({ message: 'Target course no longer exists' });
                }

                const matchedBatch = (targetCourse.batches || []).find(
                    (b: any) => String(b._id) === String(effectiveBatchId)
                );
                if (!matchedBatch) {
                    return res.status(409).json({
                        message: `Requested batch "${existingRequest.batchName || effectiveBatchId}" no longer exists in this course`,
                    });
                }
                resolvedCourseBatch = { _id: (matchedBatch as any)._id, name: matchedBatch.name };
            }
        }

        // Atomically claim the pending request so concurrent/duplicate decisions return 409 Conflict
        const processedAt = new Date();
        const claimUpdate: Record<string, unknown> = {
            status,
            processedAt,
            processedBy: req.user.id,
        };
        if (resolvedCourseBatch) {
            claimUpdate.batchId = resolvedCourseBatch._id;
            claimUpdate.batchName = resolvedCourseBatch.name;
        }
        const request = await EnrollmentRequest.findOneAndUpdate(
            { _id: id, status: 'pending' },
            { $set: claimUpdate },
            { new: true }
        );

        if (!request) {
            return res.status(409).json({
                message: 'Enrollment request was already processed by another action',
            });
        }

        const rollbackRequestToPending = async () => {
            await EnrollmentRequest.findByIdAndUpdate(request._id, {
                $set: { status: 'pending' },
                $unset: { processedAt: '', processedBy: '' },
            });
        };

        if (status === 'approved') {
            let reservedClassSeat = false;
            let updatedUserClass = false;
            try {
                if (request.targetType === 'Class') {
                    // Step 1: Atomically reserve seat in Class counting unique students across BOTH students and batches.students
                    const classCapacityFilter: Record<string, unknown> = {
                        _id: request.targetId,
                        $or: [
                            { students: request.student },
                            { 'batches.students': request.student },
                            { capacity: { $exists: false } },
                            { capacity: null },
                            { capacity: { $lte: 0 } },
                            {
                                $expr: {
                                    $lt: [
                                        {
                                            $size: {
                                                $setUnion: [
                                                    { $ifNull: ['$students', []] },
                                                    {
                                                        $reduce: {
                                                            input: { $ifNull: ['$batches', []] },
                                                            initialValue: [],
                                                            in: {
                                                                $setUnion: [
                                                                    '$$value',
                                                                    { $ifNull: ['$$this.students', []] },
                                                                ],
                                                            },
                                                        },
                                                    },
                                                ],
                                            },
                                        },
                                        '$capacity',
                                    ],
                                },
                            },
                        ],
                    };
                    const updatedClass = await Class.findOneAndUpdate(
                        classCapacityFilter,
                        { $addToSet: { students: request.student } },
                        { new: true }
                    );
                    if (!updatedClass) {
                        await rollbackRequestToPending();
                        return res.status(409).json({
                            message: 'Class has reached maximum capacity or no longer exists',
                        });
                    }
                    reservedClassSeat = true;

                    // Step 2: Atomically guard one-active-class invariant on User.currentClass
                    const updatedStudent = await User.findOneAndUpdate(
                        {
                            _id: request.student,
                            $or: [
                                { currentClass: null },
                                { currentClass: { $exists: false } },
                                { currentClass: request.targetId },
                            ],
                        },
                        { $set: { currentClass: request.targetId } },
                        { new: true }
                    );

                    if (!updatedStudent) {
                        await Class.findByIdAndUpdate(request.targetId, {
                            $pull: { students: request.student },
                        });
                        await rollbackRequestToPending();
                        return res.status(409).json({
                            message: 'Student was concurrently enrolled in another active class',
                        });
                    }
                    updatedUserClass = true;

                    // Step 3: Automated Role Transition: User/Applicant -> Student (Active)
                    await RoleService.transition({
                        userId: String(request.student),
                        newRole: 'student',
                        trigger: 'ENROLLMENT_APPROVAL',
                        reason: `Approved enrollment for Class ID: ${request.targetId}`,
                        changedBy: req.user.id
                    });
                } else {
                    const targetBatchId = resolvedCourseBatch?._id || request.batchId;
                    if (!targetBatchId) {
                        await rollbackRequestToPending();
                        return res.status(400).json({
                            message: 'A course batch is required to approve course enrollment. Course-only enrollment is not allowed.',
                        });
                    }
                    const courseBatchFilter: Record<string, unknown> = {
                        _id: request.targetId,
                        'batches._id': targetBatchId,
                    };
                    const courseBatchUpdate: Record<string, unknown> = {
                        $addToSet: {
                            enrolledStudents: request.student,
                            'batches.$[b].students': request.student,
                        },
                    };
                    const updatedCourse = await Course.findOneAndUpdate(
                        courseBatchFilter,
                        courseBatchUpdate,
                        {
                            arrayFilters: [{ 'b._id': targetBatchId }],
                            new: true,
                        }
                    );
                    if (!updatedCourse) {
                        await rollbackRequestToPending();
                        return res.status(409).json({
                            message: 'Target course or requested batch no longer exists',
                        });
                    }
                }
            } catch (membershipErr) {
                // Full compensating rollback in reverse order so partial writes NEVER persist
                if (updatedUserClass) {
                    await User.findOneAndUpdate(
                        { _id: request.student, currentClass: request.targetId },
                        { $unset: { currentClass: '' } }
                    );
                }
                if (reservedClassSeat) {
                    await Class.findByIdAndUpdate(request.targetId, {
                        $pull: { students: request.student },
                    });
                }
                await rollbackRequestToPending();
                throw membershipErr;
            }
        }

        // Fetch target details & student/parent for rich multi-role notifications
        const [studentDoc, targetDoc] = await Promise.all([
            User.findById(request.student).select('name parent'),
            request.targetType === 'Class'
                ? Class.findById(request.targetId).select('name classTeacher')
                : Course.findById(request.targetId).select('title teacher'),
        ]);

        const rawTargetName = (targetDoc as any)?.name || (targetDoc as any)?.title || request.targetType;
        const targetName = request.batchName ? `${rawTargetName} (Batch: ${request.batchName})` : rawTargetName;
        const teacherId = (targetDoc as any)?.classTeacher || (targetDoc as any)?.teacher;
        const statusLabel = status === 'approved' ? 'Approved' : 'Denied';
        const baseUrl = getRequestBaseUrl(req);

        const notifyTasks: Promise<unknown>[] = [
            NotificationService.send({
                recipient: new mongoose.Types.ObjectId(request.student) as any,
                type: 'ENROLLMENT',
                title: `Enrollment Request ${statusLabel}: ${targetName}`,
                content: `Your enrollment request for ${request.targetType} "${targetName}" has been ${status}.`,
                data: {
                    template: 'enrollment',
                    requestId: request._id,
                    status: statusLabel,
                    targetType: request.targetType,
                    targetName,
                    targetId: request.targetId,
                    baseUrl,
                },
                priority: status === 'approved' ? 'high' : 'medium'
            }),
        ];

        if (studentDoc?.parent) {
            notifyTasks.push(
                NotificationService.send({
                    recipient: studentDoc.parent as any,
                    type: 'ENROLLMENT',
                    title: `Child Enrollment ${statusLabel}: ${targetName}`,
                    content: `${studentDoc.name}'s enrollment request for ${request.targetType} "${targetName}" has been ${status}.`,
                    data: {
                        template: 'enrollment',
                        status: statusLabel,
                        targetType: request.targetType,
                        targetName,
                        applicantName: studentDoc.name,
                        isParent: true,
                        baseUrl,
                    },
                    priority: status === 'approved' ? 'high' : 'medium',
                })
            );
        }

        if (status === 'approved' && teacherId) {
            notifyTasks.push(
                NotificationService.send({
                    recipient: teacherId,
                    type: 'ENROLLMENT',
                    title: `New Student Enrolled: ${studentDoc?.name || 'Student'}`,
                    content: `${studentDoc?.name || 'A new student'} has been enrolled in your ${request.targetType} "${targetName}".`,
                    data: {
                        template: 'enrollment',
                        status: 'Approved',
                        targetType: request.targetType,
                        targetName,
                        applicantName: studentDoc?.name || 'Student',
                        isTeacher: true,
                        baseUrl,
                    },
                    priority: 'medium',
                })
            );
        }

        await Promise.allSettled(notifyTasks);

        res.status(200).json({ message: `Request ${status}`, request });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const updateClassFee = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { enrollmentFee } = req.body;
        await Class.findByIdAndUpdate(id, { enrollmentFee });
        res.status(200).json({ message: 'Class fee updated successfully' });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const updateCourseFee = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        const { enrollmentFee } = req.body;
        await Course.findByIdAndUpdate(id, { enrollmentFee });
        res.status(200).json({ message: 'Course fee updated successfully' });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * ADMIN - STATS
 */
export const getAdminStats = async (req: Request, res: Response) => {
    try {
        const [totalStudents, totalTeachers, totalClasses, pendingFees] = await Promise.all([
            User.countDocuments({ role: 'student' }),
            User.countDocuments({ role: 'teacher' }),
            Class.countDocuments(),
            Fee.aggregate([
                { $match: { status: { $ne: 'paid' } } },
                { $group: { _id: null, total: { $sum: '$amount' } } }
            ])
        ]);

        res.status(200).json({
            totalStudents,
            totalTeachers,
            totalClasses,
            pendingFeesAmount: pendingFees[0]?.total || 0
        });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * ADMIN - OVERSIGHT AGGREGATORS
 */

export const getStudentOversightData = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(String(id))) {
            return res.status(400).json({ message: 'Invalid student ID' });
        }
        const limit = parseAdminLimit(req.query.limit, 100, 250);
        const targetId = new mongoose.Types.ObjectId(id as string);
        const student = await User.findById(targetId).populate('currentClass', 'name');
        if (!student) return res.status(404).json({ message: 'Student not found' });

        const [attendance, fees, submissions, grades] = await Promise.all([
            Attendance.find({ student: targetId })
                .populate('course', 'title')
                .populate('class', 'name')
                .sort({ date: -1 })
                .limit(limit),
            Fee.find({ student: targetId }).sort({ dueDate: -1 }).limit(limit),
            Submission.find({ student: targetId }).populate('assignment', 'title dueDate').sort({ submittedAt: -1 }).limit(limit),
            Grade.find({ student: targetId }).populate({
                path: 'exam',
                populate: { path: 'course', select: 'title' }
            }).sort({ createdAt: -1 }).limit(limit)
        ]);

        const present = attendance.filter((r: any) => r.status === 'present').length;
        const hasAttendanceRecords = attendance.length > 0;
        const attendancePercentage = hasAttendanceRecords
            ? ((present / attendance.length) * 100).toFixed(0) + '%'
            : 'N/A';

        res.status(200).json({
            student,
            attendancePercentage,
            hasAttendanceRecords,
            attendance,
            fees,
            submissions,
            grades
        });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getTeacherOversightData = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(String(id))) {
            return res.status(400).json({ message: 'Invalid teacher ID' });
        }
        const targetId = new mongoose.Types.ObjectId(id as string);
        const teacher = await User.findById(targetId).populate('department', 'name');
        if (!teacher) return res.status(404).json({ message: 'Teacher not found' });

        const [classes, courses, assignments] = await Promise.all([
            Class.find({ classTeacher: targetId }),
            Course.find({ teacher: targetId }),
            Assignment.find({ teacher: targetId, isArchived: { $ne: true } }).select('_id')
        ]);

        const assignmentIds = assignments.map((a: any) => a._id);
        const pendingGradingCount = assignmentIds.length > 0
            ? await Submission.countDocuments({
                assignment: { $in: assignmentIds },
                status: { $in: ['submitted', 'late'] }
            })
            : 0;

        res.status(200).json({
            teacher,
            stats: {
                classesCount: classes.length,
                coursesCount: courses.length,
                pendingGrading: pendingGradingCount
            },
            classes,
            courses
        });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getParentOversightData = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(String(id))) {
            return res.status(400).json({ message: 'Invalid parent ID' });
        }
        const targetId = new mongoose.Types.ObjectId(id as string);
        const parent = await User.findById(targetId);
        if (!parent) return res.status(404).json({ message: 'Parent not found' });

        const children = await User.find({ parent: targetId, role: 'student' }).populate('currentClass', 'name');
        const childIds = children.map((c) => c._id);

        // Single batched queries eliminate N+1 per-child database calls
        const [allAttendance, allGrades] = childIds.length > 0
            ? await Promise.all([
                Attendance.find({ student: { $in: childIds } }).select('student status'),
                Grade.find({ student: { $in: childIds } }).sort({ createdAt: -1 }).select('student obtainedMarks createdAt'),
            ])
            : [[], []];

        const attendanceByChild = new Map<string, { total: number; present: number }>();
        for (const rec of allAttendance) {
            const sid = String(rec.student);
            const entry = attendanceByChild.get(sid) || { total: 0, present: 0 };
            entry.total += 1;
            if (rec.status === 'present') entry.present += 1;
            attendanceByChild.set(sid, entry);
        }

        const latestGradeByChild = new Map<string, number>();
        for (const g of allGrades) {
            const sid = String(g.student);
            if (!latestGradeByChild.has(sid)) {
                latestGradeByChild.set(sid, g.obtainedMarks);
            }
        }

        const childrenSummaries = children.map((child) => {
            const cid = String(child._id);
            const att = attendanceByChild.get(cid);
            const attendancePct = att && att.total > 0
                ? `${Math.round((att.present / att.total) * 100)}%`
                : 'N/A';

            return {
                student: child,
                summary: {
                    attendance: attendancePct,
                    hasAttendanceRecords: Boolean(att && att.total > 0),
                    recentGrade: latestGradeByChild.has(cid) ? latestGradeByChild.get(cid) : 'N/A',
                }
            };
        });

        res.status(200).json({
            parent,
            children: childrenSummaries
        });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};
