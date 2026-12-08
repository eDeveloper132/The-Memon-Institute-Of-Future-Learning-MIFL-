import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { Class } from '../schemas/models/class.model.js';
import { Course } from '../schemas/models/course.model.js';
import { User } from '../schemas/models/user.model.js';
import { EnrollmentRequest } from '../schemas/models/enrollmentRequest.model.js';
import { NotificationService } from '../services/notification.service.js';
import { mailService, getPortalBaseUrl } from '../services/mail.service.js';
import { emailTemplates } from '../services/emailTemplates.js';
import { evaluateCourseSchedule } from '../services/courseSchedule.service.js';
import chalk from 'chalk';

function getUniqueClassStudentIds(cls: any): Set<string> {
    const ids = new Set<string>();
    cls?.students?.forEach((id: any) => ids.add(String(id)));
    cls?.batches?.forEach((b: any) => b.students?.forEach((id: any) => ids.add(String(id))));
    return ids;
}

function getUniqueCourseStudentIds(course: any): Set<string> {
    const ids = new Set<string>();
    course?.enrolledStudents?.forEach((id: any) => ids.add(String(id)));
    course?.batches?.forEach((b: any) => b.students?.forEach((id: any) => ids.add(String(id))));
    return ids;
}

/**
 * Get available classes and courses for a student
 */
export const getAvailableOpportunities = async (req: any, res: Response) => {
    try {
        const studentId = String(req.user.id);
        
        // Find student to check current class
        const student = await User.findById(studentId);
        
        const [classes, courses, requests] = await Promise.all([
            Class.find().select('name gradeLevel section enrollmentFee capacity classTeacher students batches').populate('classTeacher', 'name'),
            Course.find().select('title code department enrollmentFee teacher enrolledStudents batches startDate endDate scheduleDays').populate('teacher', 'name'),
            EnrollmentRequest.find({ student: studentId, status: 'pending' })
        ]);

        // Key pending requests by BOTH targetType and targetId to avoid cross-collection collisions
        const requestMap = new Map(requests.map(r => [`${r.targetType}:${r.targetId.toString()}`, r]));

        const formatItem = (item: any, type: 'Class' | 'Course') => {
            const idStr = item._id.toString();
            const request = requestMap.get(`${type}:${idStr}`);
            
            let isEnrolled = false;
            let enrolledCount = 0;
            let isFull = false;
            let enrolledBatchId: string | null = null;
            let enrolledBatchName: string | null = null;
            let availableBatches: Array<{ _id: string; name: string; enrolledCount: number; isEnrolled: boolean }> = [];

            if (type === 'Class') {
                const members = getUniqueClassStudentIds(item);
                enrolledCount = members.size;
                isEnrolled = student?.currentClass?.toString() === idStr || members.has(studentId);
                isFull = typeof item.capacity === 'number' && item.capacity > 0 && enrolledCount >= item.capacity;
            } else {
                const members = getUniqueCourseStudentIds(item);
                enrolledCount = members.size;
                isEnrolled = members.has(studentId);
                availableBatches = (item.batches || []).map((b: any) => {
                    const batchStudents = Array.isArray(b.students) ? b.students : [];
                    const studentInBatch = batchStudents.some((sid: any) => String(sid) === studentId);
                    if (studentInBatch && !enrolledBatchId) {
                        enrolledBatchId = String(b._id);
                        enrolledBatchName = b.name;
                    }
                    return {
                        _id: String(b._id),
                        name: b.name,
                        enrolledCount: batchStudents.length,
                        isEnrolled: studentInBatch,
                    };
                });
            }

            const baseObj = item.toObject();
            const schedule = type === 'Course' ? evaluateCourseSchedule(item) : null;
            return {
                ...baseObj,
                enrolledCount,
                isFull,
                availableBatches,
                enrolledBatchId,
                enrolledBatchName,
                ...(schedule
                    ? {
                        courseScheduleStatus: schedule.status,
                        startDate: schedule.startDate,
                        endDate: schedule.endDate,
                        scheduleDays: schedule.scheduleDays,
                        scheduleDaysLabel: schedule.scheduleDaysLabel,
                    }
                    : {}),
                requestedBatchId: request?.batchId ? String(request.batchId) : null,
                requestedBatchName: request?.batchName || null,
                requestId: request?._id || null,
                enrollmentStatus: request ? 'pending' : (isEnrolled ? 'enrolled' : 'none')
            };
        };

        res.status(200).json({
            classes: classes.map(c => formatItem(c, 'Class')),
            courses: courses.map(c => formatItem(c, 'Course'))
        });
    } catch (error) {
        console.error(chalk.red('[Enrollment Controller] getAvailableOpportunities error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Apply for enrollment
 */
export const applyForEnrollment = async (req: any, res: Response) => {
    try {
        const studentId = String(req.user.id);
        const { targetType, targetId, batchId } = req.body;

        if (!['Class', 'Course'].includes(targetType)) {
            return res.status(400).json({ message: 'Invalid target type' });
        }
        if (!mongoose.Types.ObjectId.isValid(String(targetId))) {
            return res.status(400).json({ message: 'Invalid target ID' });
        }
        if (batchId !== undefined && batchId !== null && batchId !== '') {
            if (targetType !== 'Course') {
                return res.status(400).json({ message: 'Batch selection is only supported for Course applications' });
            }
            if (!mongoose.Types.ObjectId.isValid(String(batchId))) {
                return res.status(400).json({ message: 'Invalid batch ID' });
            }
        }

        const student = await User.findById(studentId);
        
        let target: any;
        if (targetType === 'Class') {
            if (student?.currentClass) {
                return res.status(400).json({ message: 'Already enrolled in a class' });
            }
            target = await Class.findById(targetId);
        } else {
            target = await Course.findById(targetId);
        }

        if (!target) return res.status(404).json({ message: `${targetType} not found` });

        // Require a valid course batch for Course enrollment applications (course-only selection is not allowed)
        let selectedBatch: { _id: mongoose.Types.ObjectId; name: string } | null = null;
        if (targetType === 'Course') {
            const courseBatches = Array.isArray(target.batches) ? target.batches : [];
            if (courseBatches.length === 0) {
                return res.status(400).json({
                    message: 'No batches are available for this course yet. Enrollment requires selecting a course batch.',
                });
            }
            if (batchId === undefined || batchId === null || batchId === '') {
                return res.status(400).json({
                    message: 'A course batch must be selected before applying for this course',
                });
            }
            const matched = courseBatches.find((b: any) => String(b._id) === String(batchId));
            if (!matched) {
                return res.status(400).json({ message: 'Selected batch does not belong to this course' });
            }
            selectedBatch = { _id: matched._id, name: matched.name };
        }

        // Check if already enrolled (including batch rosters) and enforce Class capacity
        const existingMembers = targetType === 'Class'
            ? getUniqueClassStudentIds(target)
            : getUniqueCourseStudentIds(target);

        if (existingMembers.has(studentId)) {
            return res.status(400).json({ message: `Already enrolled in this ${targetType}` });
        }

        if (
            targetType === 'Class' &&
            typeof target.capacity === 'number' &&
            target.capacity > 0 &&
            existingMembers.size >= target.capacity
        ) {
            return res.status(409).json({ message: 'This class has reached maximum capacity' });
        }
        
        const insertDoc: Record<string, unknown> = {
            student: studentId,
            targetType,
            targetId,
            status: 'pending',
            feeAtTimeOfApplication: Number((target as any).enrollmentFee || 0),
            appliedAt: new Date(),
        };
        if (selectedBatch) {
            insertDoc.batchId = selectedBatch._id;
            insertDoc.batchName = selectedBatch.name;
        }

        // Atomically insert a single pending request per (student, targetType, targetId) to prevent duplicate races
        const upsertResult: any = await EnrollmentRequest.findOneAndUpdate(
            {
                student: studentId,
                targetType,
                targetId,
                status: 'pending',
            },
            {
                $setOnInsert: insertDoc,
            },
            { upsert: true, new: true, includeResultMetadata: true }
        );

        if (upsertResult?.lastErrorObject?.updatedExisting) {
            return res.status(409).json({ message: `You already have a pending application for this ${targetType}` });
        }

        const request = upsertResult?.value ?? upsertResult;

        const rawTargetName = (target as any).name || (target as any).title || targetType;
        const targetName = selectedBatch ? `${rawTargetName} (Batch: ${selectedBatch.name})` : rawTargetName;
        const protocol = String(req.headers['x-forwarded-proto'] || req.protocol);
        const baseUrl = getPortalBaseUrl(req.get('host'), protocol);

        // Notify Admins & Linked Parent (in-app + email); send email-only receipt to Student (no redundant in-app bell alert)
        const notifyTasks: Promise<unknown>[] = [
            NotificationService.notifyAdmins({
                type: 'ENROLLMENT',
                title: `New Enrollment Request: ${targetName}`,
                content: `${student?.name || 'A student'} applied to enroll in ${targetType} "${targetName}".`,
                data: {
                    template: 'enrollment',
                    status: 'Pending Review',
                    targetName,
                    targetType,
                    applicantName: student?.name || 'Student',
                    requestId: request._id,
                    isAdminAlert: true,
                    baseUrl,
                },
                priority: 'high',
                baseUrl,
            }),
        ];

        if (student?.email && student.notificationPrefs?.email !== false) {
            notifyTasks.push(
                mailService.sendMail({
                    to: student.email,
                    subject: `[MIFL] Enrollment Application Submitted: ${targetName}`,
                    html: emailTemplates.enrollmentUpdate(
                        {
                            status: 'Pending Review',
                            targetName,
                            targetType,
                            remarks: `Your enrollment application for ${targetType} "${targetName}" has been submitted and is pending administrator review.`,
                        },
                        student.role || 'student',
                        baseUrl
                    ),
                })
            );
        }

        if (student?.parent) {
            notifyTasks.push(
                NotificationService.send({
                    recipient: student.parent as any,
                    type: 'ENROLLMENT',
                    title: `Child Enrollment Application: ${targetName}`,
                    content: `${student.name} submitted an enrollment application for ${targetType} "${targetName}".`,
                    data: {
                        template: 'enrollment',
                        status: 'Pending Review',
                        targetName,
                        targetType,
                        applicantName: student.name,
                        isParent: true,
                        baseUrl,
                    },
                    priority: 'medium',
                })
            );
        }

        await Promise.allSettled(notifyTasks);

        res.status(201).json({ message: 'Application submitted successfully', request });
    } catch (error: any) {
        if (error?.code === 11000) {
            return res.status(409).json({ message: 'You already have a pending application for this offering' });
        }
        console.error(chalk.red('[Enrollment Controller] applyForEnrollment error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Cancel pending request
 */
export const cancelEnrollmentRequest = async (req: any, res: Response) => {
    try {
        const { id } = req.params;
        const studentId = req.user.id;

        const request = await EnrollmentRequest.findOne({ _id: id, student: studentId, status: 'pending' });
        if (!request) return res.status(404).json({ message: 'Request not found' });

        request.status = 'cancelled';
        await request.save();

        try {
            const [student, targetDoc] = await Promise.all([
                User.findById(studentId).select('name email role parent notificationPrefs'),
                request.targetType === 'Class'
                    ? Class.findById(request.targetId).select('name')
                    : Course.findById(request.targetId).select('title'),
            ]);
            const targetName = (targetDoc as any)?.name || (targetDoc as any)?.title || request.targetType;
            const protocol = String(req.headers['x-forwarded-proto'] || req.protocol);
            const baseUrl = getPortalBaseUrl(req.get('host'), protocol);

            const cancelTasks: Promise<unknown>[] = [
                NotificationService.notifyAdmins({
                    type: 'ENROLLMENT',
                    title: `Enrollment Request Cancelled: ${targetName}`,
                    content: `${student?.name || 'A student'} cancelled their pending enrollment request for ${request.targetType} "${targetName}".`,
                    data: {
                        template: 'enrollment',
                        status: 'Cancelled',
                        targetName,
                        targetType: request.targetType,
                        applicantName: student?.name || 'Student',
                        isAdminAlert: true,
                        baseUrl,
                    },
                    priority: 'low',
                    baseUrl,
                }),
            ];

            if (student?.email && student.notificationPrefs?.email !== false) {
                cancelTasks.push(
                    mailService.sendMail({
                        to: student.email,
                        subject: `[MIFL] Enrollment Application Cancelled: ${targetName}`,
                        html: emailTemplates.enrollmentUpdate(
                            {
                                status: 'Cancelled',
                                targetName,
                                targetType: request.targetType,
                                remarks: `Your pending enrollment application for ${request.targetType} "${targetName}" has been cancelled.`,
                            },
                            student.role || 'student',
                            baseUrl
                        ),
                    })
                );
            }

            await Promise.allSettled(cancelTasks);
        } catch (notifyErr) {
            console.error(chalk.red('[Enrollment Controller] cancel notification error:'), notifyErr);
        }

        res.status(200).json({ message: 'Application cancelled successfully' });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};
