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
import { Grade } from '../schemas/models/exam.model.js';
import chalk from 'chalk';

function getRequestBaseUrl(req: Request): string {
    const protocol = String(req.headers['x-forwarded-proto'] || req.protocol);
    return getPortalBaseUrl(req.get('host'), protocol);
}

/**
 * ADMIN - USER MANAGEMENT (Students & Teachers)
 */

export const getAllUsers = async (req: Request, res: Response) => {
    try {
        const { role, populate } = req.query;
        const query = role ? { role } : {};

        if (role === 'parent') {
            const parents = await User.find({ role: 'parent' }).sort({ createdAt: -1 });
            const parentsWithChildren = await Promise.all(parents.map(async (p) => {
                const children = await User.find({ parent: p._id, role: 'student' }).select('name email studentId');
                return { ...p.toObject(), linkedStudents: children };
            }));
            return res.status(200).json({ users: parentsWithChildren });
        }

        let usersQuery = User.find(query as any);

        if (role === 'student' || populate === 'true') {
            usersQuery = usersQuery
                .populate('currentClass', 'name gradeLevel')
                .populate('parent', 'name email');
        }

        if (role === 'teacher') {
            usersQuery = usersQuery.populate('department', 'name code');
        }

        const users = await usersQuery.sort({ createdAt: -1 });
        res.status(200).json({ users });
    } catch (error) {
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

export const deleteUser = async (req: Request, res: Response) => {
    try {
        const { id } = req.params;
        await User.findByIdAndDelete(id);
        res.status(200).json({ message: 'User deleted successfully' });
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
            const notices = await Notice.find().sort({ isPinned: -1, createdAt: -1 });
            res.status(200).json({ notices });
        } catch (error) {
            res.status(500).json({ message: 'Internal server error' });
        }
    },
    create: async (req: any, res: Response) => {
        try {
            const { sendEmail = true, ...noticePayload } = req.body;
            const notice = await Notice.create({
                ...noticePayload,
                author: req.user.id
            });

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
        const classes = await Class.find()
            .populate('classTeacher', 'name')
            .populate('batches.students', 'name email')
            .sort({ gradeLevel: 1 });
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
        const oldClass = await Class.findById(req.params.id).select('classTeacher name');
        const updatedClass = await Class.findByIdAndUpdate(req.params.id, req.body, { new: true });
        
        if (!updatedClass) return res.status(404).json({ message: 'Class not found' });

        if (
            updatedClass.classTeacher &&
            String(oldClass?.classTeacher || '') !== String(updatedClass.classTeacher)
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

        // Extract all students who SHOULD be in this class
        const studentIds = new Set<string>();
        
        // From flat students array
        if (req.body.students) {
            req.body.students.forEach((sid: any) => studentIds.add(String(sid)));
        }

        // From batches array
        if (req.body.batches) {
            req.body.batches.forEach((batch: any) => {
                batch.students?.forEach((sid: any) => {
                    const idStr = sid._id || sid;
                    if (idStr) studentIds.add(String(idStr));
                });
            });
        }

        const finalStudentIds = Array.from(studentIds);

        // 1. Unset currentClass for students who were in this class but are no longer listed
        await User.updateMany(
            { currentClass: updatedClass._id, _id: { $nin: finalStudentIds } },
            { $unset: { currentClass: "" } }
        );

        // 2. Set currentClass for students who are now in this class
        if (finalStudentIds.length > 0) {
            await User.updateMany(
                { _id: { $in: finalStudentIds } },
                { currentClass: updatedClass._id }
            );
        }

        res.status(200).json({ message: 'Class updated', class: updatedClass });
    },
    delete: async (req: Request, res: Response) => {
        const { id } = req.params;
        await User.updateMany({ currentClass: id as string }, { $unset: { currentClass: "" } });
        await Class.findByIdAndDelete(id);
        res.status(200).json({ message: 'Class deleted' });
    }
};

export const crudCourses = {
    getAll: async (req: Request, res: Response) => {
        const courses = await Course.find()
            .populate('teacher', 'name')
            .populate('department', 'name')
            .populate('batches.students', 'name email');
        res.status(200).json({ courses });
    },
    create: async (req: Request, res: Response) => {
        const course = await Course.create(req.body);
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
    },
    update: async (req: Request, res: Response) => {
        const oldCourse = await Course.findById(req.params.id).select('teacher title');
        const updated = await Course.findByIdAndUpdate(req.params.id, req.body, { new: true });
        if (updated?.teacher && String(oldCourse?.teacher || '') !== String(updated.teacher)) {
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
    },
    delete: async (req: Request, res: Response) => {
        await Course.findByIdAndDelete(req.params.id);
        res.status(200).json({ message: 'Course deleted' });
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
            const departments = await Department.find().populate('headOfDepartment', 'name').sort({ name: 1 });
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
        const { id } = req.params;
        const { batches } = req.body;
        const updatedClass = await Class.findByIdAndUpdate(id, { batches }, { new: true })
            .populate('classTeacher', 'name')
            .populate('batches.students', 'name email');
        
        console.log(chalk.blue('[Admin Controller] updateClassBatches:'), { classId: id, batches });
        
        if (!updatedClass) return res.status(404).json({ message: 'Class not found' });

        // Extract all students who SHOULD be in this class via batches
        const studentIds = new Set<string>();
        batches.forEach((batch: any) => {
            batch.students?.forEach((sid: any) => {
                const idStr = sid._id || sid;
                if (idStr) studentIds.add(String(idStr));
            });
        });

        // Also include students in the flat list to be safe
        if (updatedClass.students) {
            updatedClass.students.forEach(sid => studentIds.add(String(sid)));
        }

        const finalStudentIds = Array.from(studentIds);

        // 1. Unset currentClass for students who are no longer in any part of this class
        await User.updateMany(
            { currentClass: updatedClass._id, _id: { $nin: finalStudentIds } },
            { $unset: { currentClass: "" } }
        );

        // 2. Set currentClass for students who are in this class
        if (finalStudentIds.length > 0) {
            await User.updateMany(
                { _id: { $in: finalStudentIds } },
                { currentClass: updatedClass._id }
            );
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
        const queryDate = date ? new Date(date as string) : new Date();
        queryDate.setHours(0, 0, 0, 0);

        // Find users of specific role
        const users = await User.find(role ? { role: role as any } : {});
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
        .populate('recordedBy', 'name');

        res.status(200).json({ records });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const manualRecordAttendance = async (req: Request, res: Response) => {
    try {
        const { userId, status, checkIn, checkOut, remarks } = req.body;
        
        const attendanceData: any = {
            student: userId,
            status,
            checkIn: checkIn ? new Date(checkIn) : new Date(),
            date: checkIn ? new Date(new Date(checkIn).setHours(0,0,0,0)) : new Date(new Date().setHours(0,0,0,0)),
            remarks,
            recordedBy: (req as any).user.id
        };

        if (checkOut) {
            attendanceData.checkOut = new Date(checkOut);
        }
        
        const record = await Attendance.create(attendanceData);

        // Notify Student & Linked Parent of Absence or Late arrival (Vercel-safe awaited)
        if (status === 'absent' || status === 'late') {
            try {
                const student = await User.findById(userId).select('name parent role');
                const baseUrl = getRequestBaseUrl(req);
                const statusLabel = status === 'late' ? 'Late' : 'Absent';
                const dateIso = (attendanceData.date as Date).toISOString();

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
        const previous = await Attendance.findById(id).select('status student date');
        const updated = await Attendance.findByIdAndUpdate(id, req.body, { new: true });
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
        const pending = await Fee.find({ status: { $ne: 'paid' } }).populate('student', 'name email');
        res.status(200).json({ pending });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const generateFeeVoucher = async (req: Request, res: Response) => {
    try {
        const { studentId, amount, type, dueDate, remarks } = req.body;
        const baseUrl = getRequestBaseUrl(req);

        if (!studentId) {
            const students = await User.find({ role: 'student', status: { $ne: 'suspended' } }).select('_id name parent');
            if (students.length === 0) {
                return res.status(400).json({ message: 'No active students found' });
            }

            const operations = students.map(s => ({
                insertOne: {
                    document: { student: s._id, amount, type, dueDate, status: 'unpaid', remarks }
                }
            }));
            
            await Fee.bulkWrite(operations);

            // Vercel-safe bulk delivery to all students AND their linked parents (persisted + personal socket + email)
            const parentIds = students
                .map((s) => s.parent)
                .filter((pid): pid is NonNullable<typeof pid> => Boolean(pid));

            await Promise.allSettled([
                NotificationService.sendToMany({
                    recipientIds: students.map((s) => s._id as mongoose.Types.ObjectId),
                    type: 'FEE',
                    title: 'New Fee Voucher Generated',
                    content: `A new fee voucher for ${type} (PKR ${amount}) has been generated. Due date: ${new Date(dueDate).toLocaleDateString()}.`,
                    data: { description: type, amount, dueDate, remarks, status: 'unpaid', isParent: false, baseUrl },
                    priority: 'high',
                    deliveryMode: 'individual',
                    baseUrl,
                }),
                parentIds.length > 0
                    ? NotificationService.sendToMany({
                        recipientIds: parentIds as mongoose.Types.ObjectId[],
                        type: 'FEE',
                        title: 'Child Fee Voucher Generated',
                        content: `A new fee voucher for ${type} (PKR ${amount}) has been generated for your child. Due date: ${new Date(dueDate).toLocaleDateString()}.`,
                        data: { description: type, amount, dueDate, remarks, status: 'unpaid', isParent: true, baseUrl },
                        priority: 'high',
                        deliveryMode: 'individual',
                        baseUrl,
                    })
                    : Promise.resolve(),
            ]);

            return res.status(201).json({ message: `Vouchers generated for ${students.length} students` });
        }

        const fee = await Fee.create({ student: studentId, amount, type, dueDate, status: 'unpaid', remarks });

        // Fetch student with real parent link
        const student = await User.findById(studentId).select('name parent');

        const notifyTasks: Promise<unknown>[] = [
            NotificationService.send({
                recipient: new mongoose.Types.ObjectId(studentId) as any,
                type: 'FEE',
                title: 'New Fee Voucher Generated',
                content: `A new fee voucher for ${type} (PKR ${amount}) has been generated. Due date: ${new Date(dueDate).toLocaleDateString()}`,
                data: { description: type, amount, dueDate, remarks, status: 'unpaid', studentName: student?.name, isParent: false, baseUrl },
                priority: 'high'
            }),
        ];

        if (student?.parent) {
            notifyTasks.push(
                NotificationService.send({
                    recipient: student.parent as any,
                    type: 'FEE',
                    title: `Child Fee Voucher Generated: ${student.name}`,
                    content: `A new fee voucher for ${student.name} (${type} - PKR ${amount}) has been generated. Due date: ${new Date(dueDate).toLocaleDateString()}`,
                    data: { description: type, amount, dueDate, remarks, status: 'unpaid', studentName: student.name, isParent: true, baseUrl },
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
        const { id } = req.params;
        const { paymentMethod, transactionId, remarks } = req.body || {};

        const fee = await Fee.findById(id).populate('student', 'name parent');
        if (!fee) return res.status(404).json({ message: 'Fee voucher not found' });

        fee.status = 'paid';
        fee.paidDate = new Date();
        if (paymentMethod && ['cash', 'card', 'online'].includes(paymentMethod)) {
            fee.paymentMethod = paymentMethod;
        }
        if (transactionId) fee.transactionId = String(transactionId);
        if (remarks) fee.remarks = String(remarks);
        await fee.save();

        const student = fee.student as any;
        const studentId = student?._id || fee.student;
        const studentName = student?.name || 'Student';
        const parentId = student?.parent;
        const baseUrl = getRequestBaseUrl(req);

        const receiptData = {
            description: fee.type,
            amount: fee.amount,
            status: 'paid',
            paidDate: fee.paidDate,
            paymentMethod: fee.paymentMethod || 'cash',
            transactionId: fee.transactionId,
            remarks: fee.remarks,
            studentName,
            baseUrl,
        };

        const tasks: Promise<unknown>[] = [
            NotificationService.send({
                recipient: studentId,
                type: 'FEE',
                title: 'Fee Payment Receipt',
                content: `Payment of PKR ${fee.amount} for ${fee.type} has been confirmed.`,
                data: { ...receiptData, isParent: false },
                priority: 'medium',
            }),
        ];

        if (parentId) {
            tasks.push(
                NotificationService.send({
                    recipient: parentId,
                    type: 'FEE',
                    title: `Fee Payment Receipt — ${studentName}`,
                    content: `Payment of PKR ${fee.amount} for ${studentName} (${fee.type}) has been confirmed.`,
                    data: { ...receiptData, isParent: true },
                    priority: 'medium',
                })
            );
        }

        await Promise.allSettled(tasks);

        res.status(200).json({ message: 'Payment recorded and receipt emailed', fee });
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
        const requests = await EnrollmentRequest.find({ status: 'pending' })
            .populate('student', 'name email studentId')
            .populate('targetId')
            .sort({ appliedAt: -1 });
        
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

        // Revalidate target existence, capacity, and one-active-class invariant BEFORE claiming approval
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
                const targetCourse = await Course.findById(existingRequest.targetId).select('title teacher');
                if (!targetCourse) {
                    return res.status(404).json({ message: 'Target course no longer exists' });
                }
            }
        }

        // Atomically claim the pending request so concurrent/duplicate decisions return 409 Conflict
        const processedAt = new Date();
        const request = await EnrollmentRequest.findOneAndUpdate(
            { _id: id, status: 'pending' },
            {
                $set: {
                    status,
                    processedAt,
                    processedBy: req.user.id,
                },
            },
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
                    // Step 1: Atomically reserve seat in Class enforcing capacity at write-lock time (prevents capacity race)
                    const classCapacityFilter: Record<string, unknown> = {
                        _id: request.targetId,
                        $or: [
                            { students: request.student },
                            { capacity: { $exists: false } },
                            { capacity: null },
                            { capacity: { $lte: 0 } },
                            {
                                $expr: {
                                    $lt: [
                                        { $size: { $ifNull: ['$students', []] } },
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
                    const updatedCourse = await Course.findByIdAndUpdate(
                        request.targetId,
                        { $addToSet: { enrolledStudents: request.student } },
                        { new: true }
                    );
                    if (!updatedCourse) {
                        await rollbackRequestToPending();
                        return res.status(404).json({ message: 'Target course no longer exists' });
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

        const targetName = (targetDoc as any)?.name || (targetDoc as any)?.title || request.targetType;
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
        const targetId = new mongoose.Types.ObjectId(id as string);
        const student = await User.findById(targetId).populate('currentClass', 'name');
        if (!student) return res.status(404).json({ message: 'Student not found' });

        const [attendance, fees, submissions, grades] = await Promise.all([
            Attendance.find({ student: targetId })
                .populate('course', 'title')
                .populate('class', 'name')
                .sort({ date: -1 }),
            Fee.find({ student: targetId }).sort({ dueDate: -1 }),
            Submission.find({ student: targetId }).populate('assignment', 'title dueDate').sort({ submittedAt: -1 }),
            Grade.find({ student: targetId }).populate({
                path: 'exam',
                populate: { path: 'course', select: 'title' }
            }).sort({ createdAt: -1 })
        ]);

        // Calculate attendance percentage
        const present = attendance.filter((r: any) => r.status === 'present').length;
        const attendancePercentage = attendance.length ? ((present / attendance.length) * 100).toFixed(0) + '%' : '0%';

        res.status(200).json({
            student,
            attendancePercentage,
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
        const targetId = new mongoose.Types.ObjectId(id as string);
        const teacher = await User.findById(targetId).populate('department', 'name');
        if (!teacher) return res.status(404).json({ message: 'Teacher not found' });

        const [classes, courses, assignments] = await Promise.all([
            Class.find({ classTeacher: targetId }),
            Course.find({ teacher: targetId }),
            Assignment.find({ teacher: targetId }).select('_id')
        ]);

        const assignmentIds = assignments.map((a: any) => a._id);
        const pendingGradingCount = await Submission.countDocuments({
            assignment: { $in: assignmentIds },
            status: { $in: ['submitted', 'late'] }
        });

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
        const targetId = new mongoose.Types.ObjectId(id as string);
        const parent = await User.findById(targetId);
        if (!parent) return res.status(404).json({ message: 'Parent not found' });

        const children = await User.find({ parent: targetId, role: 'student' }).populate('currentClass', 'name');
        
        const childrenSummaries = await Promise.all(children.map(async (child) => {
            const [attendance, latestGrade] = await Promise.all([
                Attendance.find({ student: child._id }),
                Grade.findOne({ student: child._id }).sort({ createdAt: -1 })
            ]);

            const present = attendance.filter((r: any) => r.status === 'present').length;
            const attendancePct = attendance.length ? ((present / attendance.length) * 100).toFixed(0) + '%' : '0%';

            return {
                student: child,
                summary: {
                    attendance: attendancePct,
                    recentGrade: latestGrade ? latestGrade.obtainedMarks : 'N/A'
                }
            };
        }));

        res.status(200).json({
            parent,
            children: childrenSummaries
        });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};
