import type { Request, Response } from 'express';
import { Class } from '../schemas/models/class.model.js';
import { Course } from '../schemas/models/course.model.js';
import { User } from '../schemas/models/user.model.js';
import { EnrollmentRequest } from '../schemas/models/enrollmentRequest.model.js';
import { NotificationService } from '../services/notification.service.js';
import { mailService, getPortalBaseUrl } from '../services/mail.service.js';
import { emailTemplates } from '../services/emailTemplates.js';
import chalk from 'chalk';

/**
 * Get available classes and courses for a student
 */
export const getAvailableOpportunities = async (req: any, res: Response) => {
    try {
        const studentId = req.user.id;
        
        // Find student to check current class
        const student = await User.findById(studentId);
        
        const [classes, courses, requests] = await Promise.all([
            Class.find().select('name gradeLevel section enrollmentFee classTeacher students').populate('classTeacher', 'name'),
            Course.find().select('title code department enrollmentFee teacher enrolledStudents').populate('teacher', 'name'),
            EnrollmentRequest.find({ student: studentId, status: 'pending' })
        ]);

        const requestMap = new Map(requests.map(r => [r.targetId.toString(), r]));

        const formatItem = (item: any, type: 'Class' | 'Course') => {
            const idStr = item._id.toString();
            const request = requestMap.get(idStr);
            
            let isEnrolled = false;
            if (type === 'Class') {
                isEnrolled = student?.currentClass?.toString() === idStr || 
                             (item.students && item.students.some((id: any) => id.toString() === studentId));
            } else {
                isEnrolled = item.enrolledStudents && 
                             item.enrolledStudents.some((id: any) => id.toString() === studentId);
            }

            return {
                ...item.toObject(),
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
        const studentId = req.user.id;
        const { targetType, targetId } = req.body;

        if (!['Class', 'Course'].includes(targetType)) {
            return res.status(400).json({ message: 'Invalid target type' });
        }

        const student = await User.findById(studentId);
        
        let target;
        if (targetType === 'Class') {
            if (student?.currentClass) {
                return res.status(400).json({ message: 'Already enrolled in a class' });
            }
            target = await Class.findById(targetId);
        } else {
            target = await Course.findById(targetId);
        }

        if (!target) return res.status(404).json({ message: `${targetType} not found` });

        // Check if already enrolled in this specific target
        const enrolledStudents = targetType === 'Class' ? (target as any).students : (target as any).enrolledStudents;
        if (enrolledStudents && enrolledStudents.some((id: any) => id.toString() === studentId)) {
            return res.status(400).json({ message: `Already enrolled in this ${targetType}` });
        }
        
        // Check for existing pending request for this specific target
        const existingPending = await EnrollmentRequest.findOne({ 
            student: studentId, 
            targetType,
            targetId,
            status: 'pending' 
        });
        if (existingPending) {
            return res.status(400).json({ message: `You already have a pending application for this ${targetType}` });
        }

        const request = await EnrollmentRequest.create({
            student: studentId,
            targetType,
            targetId,
            feeAtTimeOfApplication: (target as any).enrollmentFee || 0
        });

        const targetName = (target as any).name || (target as any).title || targetType;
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
    } catch (error) {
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
