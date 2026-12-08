import type { Request, Response } from 'express';
import { User } from '../schemas/models/user.model.js';
import { Attendance } from '../schemas/models/attendance.model.js';
import { Fee } from '../schemas/models/fee.model.js';
import { Course } from '../schemas/models/course.model.js';
import { Grade } from '../schemas/models/exam.model.js';
import { Class } from '../schemas/models/class.model.js';
import { Assignment, Submission } from '../schemas/models/assignment.model.js';
import { Material } from '../schemas/models/material.model.js';
import { Quiz, QuizAttempt } from '../schemas/models/quiz.model.js';
import { Message } from '../schemas/models/message.model.js';
import { Notice } from '../schemas/models/notice.model.js';
import { EnrollmentRequest } from '../schemas/models/enrollmentRequest.model.js';
import { NotificationService } from '../services/notification.service.js';
import { mailService, getPortalBaseUrl } from '../services/mail.service.js';
import { emailTemplates } from '../services/emailTemplates.js';
import { canDirectMessage, validateAttachments } from '../services/messaging.service.js';
import { sanityService } from '../services/sanity.service.js';
import {
    evaluateCourseSchedule,
    computeCourseAttendancePerformance,
} from '../services/courseSchedule.service.js';
import {
    enrichGradeRecords,
    computeCourseWeightedSummaries,
} from '../services/grading.service.js';
import mongoose from 'mongoose';
import chalk from 'chalk';

function parseBoundedLimit(raw: unknown, defaultLimit = 100, maxLimit = 200): number {
    const parsed = parseInt(String(raw || ''), 10);
    if (Number.isNaN(parsed) || parsed <= 0) return defaultLimit;
    return Math.min(parsed, maxLimit);
}

/**
 * Student-safe quiz DTO: strips correctAnswer from every question and exposes total maxPoints.
 */
export function toStudentSafeQuiz(quiz: any) {
    const obj = typeof quiz?.toObject === 'function' ? quiz.toObject() : { ...quiz };
    const safeQuestions = Array.isArray(obj.questions)
        ? obj.questions.map((q: any) => ({
            _id: q._id,
            questionText: q.questionText,
            options: Array.isArray(q.options) ? q.options : [],
            points: typeof q.points === 'number' && q.points > 0 ? q.points : 1,
        }))
        : [];
    const maxPoints = safeQuestions.reduce((sum: number, q: any) => sum + (q.points || 1), 0);

    return {
        ...obj,
        questions: safeQuestions,
        maxPoints,
    };
}

export function buildStudentNoticeQuery(studentClassId: unknown, now: Date) {
    const classScope = studentClassId
        ? {
            $or: [
                { targetClass: { $exists: false } },
                { targetClass: null },
                { targetClass: studentClassId },
            ],
        }
        : {
            $or: [
                { targetClass: { $exists: false } },
                { targetClass: null },
            ],
        };

    return {
        $and: [
            { audience: { $in: ['all', 'students'] } },
            {
                $or: [
                    { expiryDate: { $exists: false } },
                    { expiryDate: null },
                    { expiryDate: { $gte: now } },
                ],
            },
            classScope,
        ],
    };
}

function getRequestBaseUrl(req: any): string {
    const protocol = String(req.headers?.['x-forwarded-proto'] || req.protocol || 'https');
    return getPortalBaseUrl(req.get?.('host'), protocol);
}

/**
 * STUDENT - PROFILE MANAGEMENT
 */
export const getMyProfile = async (req: any, res: Response) => {
    try {
        const user = await User.findById(req.user.id).populate('currentClass', 'name');
        if (!user) return res.status(404).json({ message: 'Student not found' });
        res.status(200).json({ user });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const updateMyDetails = async (req: any, res: Response) => {
    try {
        const { phoneNumber, address } = req.body;
        const user = await User.findByIdAndUpdate(
            req.user.id,
            { phoneNumber, address },
            { new: true }
        );
        res.status(200).json({ message: 'Details updated', user });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * STUDENT - ACADEMIC LOGIC
 */
export const enrollCourse = async (req: any, res: Response) => {
    try {
        const { courseId } = req.params;
        const { batchId } = req.body || {};
        const studentId = String(req.user.id);

        if (!mongoose.Types.ObjectId.isValid(String(courseId))) {
            return res.status(400).json({ message: 'Invalid course ID' });
        }
        if (batchId !== undefined && batchId !== null && batchId !== '' && !mongoose.Types.ObjectId.isValid(String(batchId))) {
            return res.status(400).json({ message: 'Invalid batch ID' });
        }

        const course: any = await Course.findById(courseId);
        if (!course) return res.status(404).json({ message: 'Course not found' });

        const courseBatches = Array.isArray(course.batches) ? course.batches : [];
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
        const selectedBatch: { _id: mongoose.Types.ObjectId; name: string } = { _id: matched._id, name: matched.name };

        const alreadyEnrolled =
            course.enrolledStudents?.some((id: any) => String(id) === studentId) ||
            course.batches?.some((b: any) => b.students?.some((id: any) => String(id) === studentId));
        if (alreadyEnrolled) {
            return res.status(400).json({ message: 'Already enrolled in this Course' });
        }

        const insertPayload: Record<string, unknown> = {
            student: studentId,
            targetType: 'Course',
            targetId: courseId,
            status: 'pending',
            feeAtTimeOfApplication: Number(course.enrollmentFee || 0),
            appliedAt: new Date(),
        };
        if (selectedBatch) {
            insertPayload.batchId = selectedBatch._id;
            insertPayload.batchName = selectedBatch.name;
        }

        // Route course enrollment atomically through the canonical EnrollmentRequest workflow (no bypass, race-safe)
        const upsertResult: any = await EnrollmentRequest.findOneAndUpdate(
            {
                student: studentId,
                targetType: 'Course',
                targetId: courseId,
                status: 'pending',
            },
            {
                $setOnInsert: insertPayload,
            },
            { upsert: true, new: true, includeResultMetadata: true }
        );
        if (upsertResult?.lastErrorObject?.updatedExisting) {
            return res.status(409).json({
                message: 'You already have a pending enrollment application for this Course',
                request: upsertResult.value,
            });
        }
        const request = upsertResult?.value ?? upsertResult;

        try {
            const student = await User.findById(studentId).select('name email role parent notificationPrefs');
            const studentName = student?.name || 'A student';
            const baseUrl = getRequestBaseUrl(req);

            const tasks: Promise<unknown>[] = [
                NotificationService.notifyAdmins({
                    type: 'ENROLLMENT',
                    title: `New Enrollment Request: ${course.title}`,
                    content: `${studentName} applied to enroll in Course "${course.title}".`,
                    data: {
                        template: 'enrollment',
                        status: 'Pending Review',
                        targetType: 'Course',
                        targetName: course.title,
                        applicantName: studentName,
                        requestId: request._id,
                        isAdminAlert: true,
                        baseUrl,
                    },
                    priority: 'high',
                    baseUrl,
                }),
            ];

            if (student?.email && student.notificationPrefs?.email !== false) {
                tasks.push(
                    mailService.sendMail({
                        to: student.email,
                        subject: `[MIFL] Enrollment Application Submitted: ${course.title}`,
                        html: emailTemplates.enrollmentUpdate(
                            {
                                status: 'Pending Review',
                                targetType: 'Course',
                                targetName: course.title,
                                remarks: `Your enrollment application for Course "${course.title}" has been submitted and is pending administrator review.`,
                            },
                            student.role || 'student',
                            baseUrl
                        ),
                    })
                );
            }

            if (student?.parent) {
                tasks.push(
                    NotificationService.send({
                        recipient: student.parent as any,
                        type: 'ENROLLMENT',
                        title: `Child Enrollment Application: ${course.title}`,
                        content: `${studentName} submitted an enrollment application for Course "${course.title}".`,
                        data: {
                            template: 'enrollment',
                            status: 'Pending Review',
                            targetType: 'Course',
                            targetName: course.title,
                            applicantName: studentName,
                            isParent: true,
                            baseUrl,
                        },
                        priority: 'medium',
                    })
                );
            }

            await Promise.allSettled(tasks);
        } catch (err) {
            console.error('[Student Controller] Enrollment notification error:', err);
        }

        res.status(202).json({
            message: 'Enrollment application submitted and pending administrator approval',
            request,
        });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getMyAttendance = async (req: any, res: Response) => {
    try {
        const studentId = String(req.user.id);
        const limit = parseBoundedLimit(req.query?.limit, 200, 500);
        const [records, enrolledCourses] = await Promise.all([
            Attendance.find({ student: studentId })
                .populate('course', 'title startDate endDate scheduleDays')
                .populate('class', 'name gradeLevel section')
                .sort({ date: -1 })
                .limit(limit),
            Course.find({
                $or: [
                    { enrolledStudents: studentId },
                    { 'batches.students': studentId },
                ],
            }).select('title code startDate endDate scheduleDays'),
        ]);

        const enrolledCourseIds = (enrolledCourses || []).map((c: any) => c._id);
        // Fetch complete uncapped attendance history for enrolled courses so performance is never truncated by UI row limit
        const fullCourseAttendance = enrolledCourseIds.length > 0
            ? await Attendance.find({
                student: studentId,
                course: { $in: enrolledCourseIds },
            }).select('student course status date')
            : [];

        const coursePerformance = (enrolledCourses || []).map((course: any) => {
            const cid = String(course._id);
            const courseRecords = (fullCourseAttendance || []).filter(
                (r: any) => r.course && String(r.course._id || r.course) === cid
            );
            const perf = computeCourseAttendancePerformance(course, [studentId], courseRecords as any);
            const schedule = evaluateCourseSchedule(course);
            const mine = perf.studentStats[0] || {
                percentage: null,
                hasRecords: false,
                totalSessions: 0,
                present: 0,
                absent: 0,
                late: 0,
                excused: 0,
                standing: 'No Records',
            };
            return {
                courseId: cid,
                title: course.title,
                code: course.code || '',
                scheduleDays: perf.scheduleDays,
                scheduleDaysLabel: perf.scheduleDaysLabel,
                courseScheduleStatus: schedule.status,
                startDate: schedule.startDate,
                endDate: schedule.endDate,
                expectedScheduledSessions: perf.expectedScheduledSessions,
                totalSessions: mine.totalSessions,
                present: mine.present,
                absent: mine.absent,
                late: mine.late,
                excused: mine.excused,
                percentage: mine.percentage,
                standing: mine.standing,
            };
        });

        res.status(200).json({ records, coursePerformance });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getMyResults = async (req: any, res: Response) => {
    try {
        const limit = parseBoundedLimit(req.query?.limit, 100, 300);
        const rawResults = await Grade.find({ student: req.user.id })
            .populate({
                path: 'exam',
                populate: { path: 'course', select: 'title' }
            })
            .sort({ createdAt: -1 })
            .limit(limit);
        const results = enrichGradeRecords(rawResults);
        const courseSummaries = computeCourseWeightedSummaries(rawResults);
        res.status(200).json({ results, courseSummaries });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * STUDENT - FINANCIAL LOGIC
 */
export const getMyFees = async (req: any, res: Response) => {
    try {
        const limit = parseBoundedLimit(req.query?.limit, 100, 300);
        const vouchers = await Fee.find({ student: req.user.id })
            .sort({ dueDate: -1 })
            .limit(limit);
        res.status(200).json({ vouchers });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * STUDENT - ASSIGNMENTS & MATERIALS
 */
export const getMyAssignments = async (req: any, res: Response) => {
    try {
        const studentId = String(req.user.id);
        const limit = parseBoundedLimit(req.query?.limit, 100, 200);

        const [user, enrolledCourses] = await Promise.all([
            User.findById(studentId).select('currentClass'),
            Course.find({
                $or: [
                    { enrolledStudents: studentId },
                    { 'batches.students': studentId },
                ],
            }).select('_id batches'),
        ]);

        const courseIds = enrolledCourses.map((c) => c._id);
        const studentBatchIds: mongoose.Types.ObjectId[] = [];
        for (const c of enrolledCourses) {
            c.batches?.forEach((b: any) => {
                if (b._id && b.students?.some((s: any) => String(s) === studentId)) {
                    studentBatchIds.push(b._id);
                }
            });
        }

        const eligibilityClauses: Record<string, unknown>[] = [];
        if (user?.currentClass) {
            eligibilityClauses.push({ class: user.currentClass });
        }
        if (courseIds.length > 0) {
            eligibilityClauses.push({
                course: { $in: courseIds },
                $or: [
                    { batch: { $exists: false } },
                    { batch: null },
                    ...(studentBatchIds.length > 0 ? [{ batch: { $in: studentBatchIds } }] : []),
                ],
            });
        }

        if (eligibilityClauses.length === 0) {
            return res.status(200).json({ assignments: [], submissions: [] });
        }

        const assignments = await Assignment.find({
            isArchived: { $ne: true },
            $or: eligibilityClauses,
        })
            .populate('course', 'title')
            .populate('class', 'name')
            .populate('teacher', 'name')
            .sort({ dueDate: 1 })
            .limit(limit);

        const assignmentIds = assignments.map((a) => a._id);
        const submissions = assignmentIds.length > 0
            ? await Submission.find({ student: studentId, assignment: { $in: assignmentIds } })
            : [];

        res.status(200).json({ assignments, submissions });
    } catch (error) {
        console.error(chalk.red('[Student Controller] getMyAssignments error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const uploadAssignmentAttachment = async (req: Request, res: Response) => {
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
        console.error(chalk.red('[Student Controller] uploadAssignmentAttachment error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const submitAssignment = async (req: any, res: Response) => {
    try {
        const { assignmentId } = req.params;
        const studentId = String(req.user.id);

        if (!mongoose.Types.ObjectId.isValid(String(assignmentId))) {
            return res.status(400).json({ message: 'Invalid assignment ID' });
        }

        const assignment: any = await Assignment.findById(assignmentId).populate('course', 'title enrolledStudents batches');
        if (!assignment || assignment.isArchived) {
            return res.status(404).json({ message: 'Assignment not found' });
        }

        // Verify student eligibility (class OR course/batch membership)
        const studentDoc = await User.findById(studentId).select('name email role currentClass notificationPrefs');
        const matchesClass = Boolean(
            assignment.class &&
            studentDoc?.currentClass &&
            String(studentDoc.currentClass) === String(assignment.class)
        );
        const courseObj = assignment.course as any;
        const inCourseRoster = Boolean(
            courseObj?.enrolledStudents?.some((s: any) => String(s) === studentId) ||
            courseObj?.batches?.some((b: any) => b.students?.some((s: any) => String(s) === studentId))
        );
        const matchesBatch = !assignment.batch || Boolean(
            courseObj?.batches?.some(
                (b: any) => String(b._id) === String(assignment.batch) && b.students?.some((s: any) => String(s) === studentId)
            )
        );

        if (!matchesClass && !(inCourseRoster && matchesBatch)) {
            return res.status(403).json({ message: 'You are not eligible to submit this assignment' });
        }

        // Prevent overwriting already-graded submissions
        const existingSubmission = await Submission.findOne({ assignment: assignmentId, student: studentId });
        if (existingSubmission && existingSubmission.status === 'graded') {
            return res.status(400).json({ message: 'This submission has already been graded and cannot be modified' });
        }

        // Strict field allowlist (NEVER accept grade, feedback, gradedBy, or caller status)
        const content = typeof req.body?.content === 'string' ? req.body.content.trim() : '';
        const validatedAttachments = validateAttachments(req.body?.attachments);
        if (!validatedAttachments.valid) {
            return res.status(400).json({ message: validatedAttachments.error });
        }

        if (!content && validatedAttachments.urls.length === 0) {
            return res.status(400).json({ message: 'Submission text or attachment is required' });
        }

        const now = new Date();
        const computedStatus = assignment.dueDate && now > new Date(assignment.dueDate) ? 'late' : 'submitted';

        const submission = await Submission.findOneAndUpdate(
            { assignment: assignmentId, student: studentId },
            {
                $set: {
                    content,
                    attachments: validatedAttachments.urls,
                    submittedAt: now,
                    status: computedStatus,
                },
            },
            { upsert: true, new: true, runValidators: true }
        );

        // Notify teacher (in-app + email); send email-only submission receipt to student
        const baseUrl = getRequestBaseUrl(req);
        const courseTitle = courseObj?.title;
        const studentName = studentDoc?.name || 'A student';

        const submitTasks: Promise<unknown>[] = [
            NotificationService.send({
                recipient: new mongoose.Types.ObjectId(assignment.teacher) as any,
                type: 'ACADEMIC',
                title: `New Assignment Submission: ${assignment.title}`,
                content: `${studentName} submitted the assignment "${assignment.title}".`,
                data: {
                    title: assignment.title,
                    course: courseTitle,
                    studentName,
                    assignmentId: assignment._id,
                    submissionId: submission._id,
                    studentId,
                    baseUrl,
                },
                priority: 'medium'
            }),
        ];

        if (studentDoc?.email && studentDoc.notificationPrefs?.email !== false) {
            submitTasks.push(
                mailService.sendMail({
                    to: studentDoc.email,
                    subject: `[MIFL] Assignment Submitted: ${assignment.title}`,
                    html: emailTemplates.academicUpdate(
                        `Assignment Submitted: ${assignment.title}`,
                        {
                            title: assignment.title,
                            course: courseTitle,
                            description: `Your submission for "${assignment.title}" has been received.`,
                        },
                        studentDoc.role || 'student',
                        baseUrl
                    ),
                })
            );
        }

        await Promise.allSettled(submitTasks);

        res.status(201).json({ message: 'Assignment submitted', submission });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getMyMaterials = async (req: any, res: Response) => {
    try {
        const studentId = String(req.user.id);
        const limit = parseBoundedLimit(req.query?.limit, 100, 200);
        const [user, courses] = await Promise.all([
            User.findById(studentId).select('currentClass'),
            Course.find({
                $or: [
                    { enrolledStudents: studentId },
                    { 'batches.students': studentId },
                ],
            }).select('_id'),
        ]);
        const courseIds = courses.map(c => c._id);

        const orConditions: any[] = [];
        if (courseIds.length > 0) orConditions.push({ course: { $in: courseIds } });
        if (user?.currentClass) orConditions.push({ class: user.currentClass });

        if (orConditions.length === 0) {
            return res.status(200).json({ materials: [] });
        }

        const materials = await Material.find({ $or: orConditions })
            .populate('course', 'title')
            .populate('class', 'name')
            .populate('teacher', 'name')
            .sort({ createdAt: -1 })
            .limit(limit);

        res.status(200).json({ materials });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Determine whether a student belongs to a quiz's required cohort.
 * - Always requires enrollment in the quiz's course (direct or via any course batch).
 * - When optional `quiz.class` is set, also requires membership in that class.
 * - When optional `quiz.batch` is set, also requires membership in that specific batch.
 * - Legacy quizzes without `class`/`batch` remain accessible course-wide.
 */
export function isStudentEligibleForQuiz(
    quiz: { course?: any; class?: any; batch?: string },
    studentId: string,
    courseDoc: { enrolledStudents?: any[]; batches?: any[] } | null | undefined,
    classDoc?: { _id?: any; students?: any[]; batches?: any[] } | null,
    studentCurrentClassId?: string | null
): boolean {
    if (!courseDoc) return false;
    const sid = String(studentId);
    const inCourseDirect = Array.isArray(courseDoc.enrolledStudents)
        && courseDoc.enrolledStudents.some((id: any) => String(id) === sid);
    const courseBatches = Array.isArray(courseDoc.batches) ? courseDoc.batches : [];
    const inAnyCourseBatch = courseBatches.some(
        (b: any) => Array.isArray(b?.students) && b.students.some((id: any) => String(id) === sid)
    );
    if (!inCourseDirect && !inAnyCourseBatch) return false;

    if (quiz.class) {
        const targetClassId = String((quiz.class as any)?._id || quiz.class);
        const inClassDirect = Array.isArray(classDoc?.students)
            && classDoc!.students.some((id: any) => String(id) === sid);
        const classBatches = Array.isArray(classDoc?.batches) ? classDoc!.batches : [];
        const inClassBatch = classBatches.some(
            (b: any) => Array.isArray(b?.students) && b.students.some((id: any) => String(id) === sid)
        );
        const matchesCurrentClass = Boolean(studentCurrentClassId && String(studentCurrentClassId) === targetClassId);
        if (!inClassDirect && !inClassBatch && !matchesCurrentClass) return false;
    }

    if (quiz.batch && String(quiz.batch).trim()) {
        const batchKey = String(quiz.batch).trim();
        const classBatches = Array.isArray(classDoc?.batches) ? classDoc!.batches : [];
        const matchedCourseBatch = courseBatches.find(
            (b: any) => String(b?._id) === batchKey || (b?.name && String(b.name) === batchKey)
        );
        const matchedBatch = matchedCourseBatch || classBatches.find(
            (b: any) => String(b?._id) === batchKey || (b?.name && String(b.name) === batchKey)
        );
        if (!matchedBatch) return false;
        const inMatchedBatch = Array.isArray(matchedBatch.students)
            && matchedBatch.students.some((id: any) => String(id) === sid);
        if (!inMatchedBatch) return false;
    }

    return true;
}

/**
 * STUDENT - QUIZZES
 */
export const getAvailableQuizzes = async (req: any, res: Response) => {
    try {
        const studentId = String(req.user.id);
        const limit = parseBoundedLimit(req.query?.limit, 50, 100);
        const courses = await Course.find({
            $or: [
                { enrolledStudents: studentId },
                { 'batches.students': studentId },
            ],
        }).select('_id enrolledStudents batches');
        const courseIds = courses.map(c => c._id);

        if (courseIds.length === 0) {
            return res.status(200).json({ quizzes: [], attempts: [] });
        }

        const courseMap = new Map<string, any>();
        courses.forEach((c: any) => courseMap.set(String(c._id), c));

        const rawQuizzes = await Quiz.find({ course: { $in: courseIds }, isActive: true })
            .populate('course', 'title')
            .sort({ startTime: -1 })
            .limit(limit);

        const scopedClassIds = Array.from(
            new Set(
                rawQuizzes
                    .map((q: any) => (q.class ? String(q.class?._id || q.class) : null))
                    .filter((cid): cid is string => Boolean(cid))
            )
        );

        const classMap = new Map<string, any>();
        let studentCurrentClassId: string | null = null;
        if (scopedClassIds.length > 0) {
            const [classDocs, userDoc] = await Promise.all([
                Class.find({ _id: { $in: scopedClassIds } }).select('_id students batches'),
                User.findById(studentId).select('currentClass'),
            ]);
            (classDocs || []).forEach((cls: any) => classMap.set(String(cls._id), cls));
            studentCurrentClassId = userDoc?.currentClass ? String(userDoc.currentClass) : null;
        }

        const eligibleRawQuizzes = rawQuizzes.filter((q: any) => {
            const qCourseId = String(q.course?._id || q.course);
            const qClassId = q.class ? String(q.class?._id || q.class) : null;
            return isStudentEligibleForQuiz(
                q,
                studentId,
                courseMap.get(qCourseId),
                qClassId ? classMap.get(qClassId) : null,
                studentCurrentClassId
            );
        });

        // Strip answer keys from student-facing quiz payloads
        const quizzes = eligibleRawQuizzes.map((q) => toStudentSafeQuiz(q));
        const quizIds = eligibleRawQuizzes.map((q) => q._id);
        const attempts = quizIds.length > 0
            ? await QuizAttempt.find({ student: studentId, quiz: { $in: quizIds } })
            : [];

        res.status(200).json({ quizzes, attempts });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const attemptQuiz = async (req: any, res: Response) => {
    try {
        const { quizId } = req.params;
        const { answers, isAutoSubmit } = req.body || {};
        const studentId = String(req.user.id);

        if (!mongoose.Types.ObjectId.isValid(String(quizId))) {
            return res.status(400).json({ message: 'Invalid quiz ID' });
        }

        const quiz = await Quiz.findById(quizId);
        if (!quiz) return res.status(404).json({ message: 'Quiz not found' });
        if (!quiz.isActive) return res.status(400).json({ message: 'Quiz is no longer active' });

        // Verify course enrollment AND optional class/batch cohort scoping
        const [courseDoc, classDoc, studentClassUser] = await Promise.all([
            Course.findById(quiz.course).select('_id enrolledStudents batches'),
            quiz.class ? Class.findById(quiz.class).select('_id students batches') : Promise.resolve(null),
            quiz.class ? User.findById(studentId).select('currentClass') : Promise.resolve(null),
        ]);
        const eligible = isStudentEligibleForQuiz(
            quiz,
            studentId,
            courseDoc,
            classDoc,
            studentClassUser?.currentClass ? String(studentClassUser.currentClass) : null
        );
        if (!eligible) {
            return res.status(403).json({ message: 'You are not eligible to attempt this quiz cohort' });
        }

        // Enforce schedule startTime and duration window server-side (60s grace buffer for network latency/auto-submit)
        const now = new Date();
        if (quiz.startTime) {
            const startMs = new Date(quiz.startTime).getTime();
            if (Number.isFinite(startMs)) {
                if (now.getTime() < startMs) {
                    return res.status(400).json({ message: 'This quiz has not started yet' });
                }
                const durationMins = Number(quiz.duration);
                if (Number.isFinite(durationMins) && durationMins > 0) {
                    const graceMs = 60 * 1000;
                    const endMs = startMs + durationMins * 60 * 1000 + graceMs;
                    if (now.getTime() > endMs) {
                        return res.status(400).json({ message: 'Quiz submission window has closed' });
                    }
                }
            }
        }

        const existingAttempt = await QuizAttempt.findOne({ quiz: quizId, student: studentId });
        if (existingAttempt) {
            return res.status(400).json({ message: 'Quiz already attempted' });
        }

        if (!Array.isArray(answers)) {
            return res.status(400).json({ message: 'Answers array is required' });
        }

        // Validate and deduplicate answers by questionIndex so duplicate indices cannot inflate score
        const answerMap = new Map<number, number>();
        for (const ans of answers) {
            const qIdx = Number(ans?.questionIndex);
            const selOpt = Number(ans?.selectedOption);
            if (!Number.isInteger(qIdx) || qIdx < 0 || qIdx >= quiz.questions.length) {
                return res.status(400).json({ message: `Invalid question index: ${ans?.questionIndex}` });
            }
            const question = quiz.questions[qIdx];
            if (!question || !Number.isInteger(selOpt) || selOpt < 0 || selOpt >= question.options.length) {
                return res.status(400).json({ message: `Invalid selected option for question ${qIdx + 1}` });
            }
            answerMap.set(qIdx, selOpt);
        }

        if (!isAutoSubmit && answerMap.size < quiz.questions.length) {
            return res.status(400).json({ message: 'Please answer all questions before submitting' });
        }

        let score = 0;
        const sanitizedAnswers: Array<{ questionIndex: number; selectedOption: number }> = [];
        let maxScore = 0;

        quiz.questions.forEach((question, qIdx) => {
            const pts = typeof question.points === 'number' && question.points > 0 ? question.points : 1;
            maxScore += pts;
            const selectedOption = answerMap.get(qIdx);
            if (selectedOption !== undefined) {
                sanitizedAnswers.push({ questionIndex: qIdx, selectedOption });
                if (question.correctAnswer === selectedOption) {
                    score += pts;
                }
            }
        });

        const attempt = await QuizAttempt.create({
            quiz: quizId,
            student: studentId,
            answers: sanitizedAnswers,
            score,
            submittedAt: now,
        });

        // Notify Student, Linked Parent, and Quiz Teacher with quiz result
        try {
            const percentage = maxScore > 0 ? Math.round((score / maxScore) * 100) : undefined;
            const [studentDoc, courseDoc] = await Promise.all([
                User.findById(studentId).select('name parent'),
                quiz.course ? Course.findById(quiz.course).select('title') : Promise.resolve(null),
            ]);
            const studentName = studentDoc?.name || 'Student';
            const courseTitle = courseDoc?.title;
            const baseUrl = getRequestBaseUrl(req);

            const tasks: Promise<unknown>[] = [
                NotificationService.send({
                    recipient: studentId as any,
                    type: 'ACADEMIC',
                    title: `Quiz Result: ${quiz.title}`,
                    content: `You completed "${quiz.title}" and scored ${score}${maxScore ? ` / ${maxScore}` : ''}.`,
                    data: {
                        template: 'grade',
                        category: 'Quiz',
                        title: quiz.title,
                        course: courseTitle,
                        score,
                        maxScore: maxScore || undefined,
                        percentage,
                        isParent: false,
                        baseUrl,
                    },
                    priority: 'medium',
                }),
            ];

            if (studentDoc?.parent) {
                tasks.push(
                    NotificationService.send({
                        recipient: studentDoc.parent as any,
                        type: 'ACADEMIC',
                        title: `Child Quiz Result: ${studentName} — ${quiz.title}`,
                        content: `${studentName} completed "${quiz.title}" with a score of ${score}${maxScore ? ` / ${maxScore}` : ''}.`,
                        data: {
                            template: 'grade',
                            category: 'Quiz',
                            title: quiz.title,
                            course: courseTitle,
                            score,
                            maxScore: maxScore || undefined,
                            percentage,
                            studentName,
                            isParent: true,
                            baseUrl,
                        },
                        priority: 'medium',
                    })
                );
            }

            if (quiz.teacher) {
                tasks.push(
                    NotificationService.send({
                        recipient: quiz.teacher as any,
                        type: 'ACADEMIC',
                        title: `Quiz Completed: ${quiz.title}`,
                        content: `${studentName} completed "${quiz.title}" and scored ${score}${maxScore ? ` / ${maxScore}` : ''}.`,
                        data: {
                            title: quiz.title,
                            course: courseTitle,
                            studentName,
                            description: `${studentName} scored ${score}${maxScore ? ` / ${maxScore}` : ''}${percentage !== undefined ? ` (${percentage}%)` : ''}.`,
                            baseUrl,
                        },
                        priority: 'low',
                    })
                );
            }

            await Promise.allSettled(tasks);
        } catch (notifyErr) {
            console.error('[Student Controller] attemptQuiz notification error:', notifyErr);
        }

        res.status(201).json({ message: 'Quiz attempt recorded', attempt, maxPoints: maxScore });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * STUDENT - NOTICES
 */
export const getMyNotices = async (req: any, res: Response) => {
    try {
        const limit = parseBoundedLimit(req.query?.limit, 100, 200);
        const user = await User.findById(req.user.id).select('currentClass');
        const query = buildStudentNoticeQuery(user?.currentClass, new Date());

        const notices = await Notice.find(query as Record<string, any>)
            .sort({ isPinned: -1, createdAt: -1 })
            .limit(limit)
            .populate('author', 'name');
        res.status(200).json({ notices });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getMyRoadmaps = async (req: any, res: Response) => {
    try {
        const studentId = String(req.user.id);
        const user = await User.findById(studentId).populate('currentClass');
        
        if (!user) return res.status(404).json({ message: 'User not found' });

        // Find courses where the student is directly enrolled OR enrolled via a batch
        const rawCourses = await Course.find({
            $or: [
                { enrolledStudents: studentId },
                { 'batches.students': studentId }
            ]
        })
            .select('title code outline curriculumSections batches teacher updatedAt startDate endDate scheduleDays')
            .populate('teacher', 'name');

        const myCourses = (rawCourses || []).map((course: any) => {
            const obj = typeof course.toObject === 'function' ? course.toObject() : { ...course };
            const matchedBatch = (obj.batches || []).find((b: any) =>
                Array.isArray(b.students) && b.students.some((sid: any) => String(sid) === studentId)
            );
            const schedule = evaluateCourseSchedule(obj);
            delete obj.batches;
            return {
                ...obj,
                enrolledBatchName: matchedBatch?.name || null,
                courseScheduleStatus: schedule.status,
                startDate: schedule.startDate,
                endDate: schedule.endDate,
                scheduleDays: schedule.scheduleDays,
                scheduleDaysLabel: schedule.scheduleDaysLabel,
            };
        });

        let rawClass: any = null;
        if (user.currentClass) {
            const classId = (user.currentClass as any)._id || user.currentClass;
            rawClass = await Class.findById(classId)
                .select('name section gradeLevel classOutline classCurriculumSections batches classTeacher updatedAt')
                .populate('classTeacher', 'name');
        } else {
            rawClass = await Class.findOne({
                $or: [
                    { students: studentId },
                    { 'batches.students': studentId }
                ]
            })
                .select('name section gradeLevel classOutline classCurriculumSections batches classTeacher updatedAt')
                .populate('classTeacher', 'name');
        }

        let myClass = null;
        if (rawClass) {
            const obj = typeof rawClass.toObject === 'function' ? rawClass.toObject() : { ...rawClass };
            const matchedBatch = (obj.batches || []).find((b: any) =>
                Array.isArray(b.students) && b.students.some((sid: any) => String(sid) === studentId)
            );
            delete obj.batches;
            myClass = {
                ...obj,
                enrolledBatchName: matchedBatch?.name || null,
            };
        }

        res.status(200).json({ myClass, myCourses });
    } catch (error) {
        console.error(chalk.red('[Student Controller] getMyRoadmaps error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * STUDENT - MESSAGING
 */
export const getStudentChatHistory = async (req: any, res: Response) => {
    try {
        const { partnerId } = req.query;
        if (!partnerId) return res.status(400).json({ message: 'Partner ID is required' });

        const allowed = await canDirectMessage(String(req.user.id), String(req.user.role), String(partnerId));
        if (!allowed) {
            return res.status(403).json({ message: 'Not authorized to access this conversation' });
        }

        const messages = await Message.find({
            group: { $exists: false },
            $or: [
                { sender: req.user.id, receiver: partnerId },
                { sender: partnerId, receiver: req.user.id }
            ]
        }).sort({ createdAt: 1 });

        res.status(200).json({ messages });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getStudentConversations = async (req: any, res: Response) => {
    try {
        const messages = await Message.find({
            $or: [{ sender: req.user.id }, { receiver: req.user.id }]
        }).sort({ createdAt: -1 });

        const partnerIds = new Set();
        messages.forEach(m => {
            if (!m.group) {
                const partnerId = m.sender.toString() === req.user.id ? m.receiver?.toString() : m.sender.toString();
                if (partnerId) partnerIds.add(partnerId);
            }
        });

        const partners = await User.find({ _id: { $in: Array.from(partnerIds) } } as any).select('name role profilePicture');
        res.status(200).json({ partners });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const sendStudentMessage = async (req: any, res: Response) => {
    try {
        const { receiver, content } = req.body;
        const sender = String(req.user.id);
        const trimmedContent = typeof content === 'string' ? content.trim() : '';

        if (!receiver || !trimmedContent) {
            return res.status(400).json({ message: 'Receiver and message content are required' });
        }

        const allowed = await canDirectMessage(sender, String(req.user.role), String(receiver));
        if (!allowed) {
            return res.status(403).json({ message: 'Not authorized to message this user' });
        }

        const newMessage = await Message.create({
            sender,
            receiver,
            content: trimmedContent
        });

        req.io?.to(receiver).emit('receiveMessage', newMessage);
        req.io?.to(sender).emit('messageSent', newMessage);

        try {
            const isOnline = (req.io?.sockets.adapter.rooms.get(receiver)?.size ?? 0) > 0;
            if (!isOnline && content) {
                const senderUser = await User.findById(sender).select('name');
                await NotificationService.sendThrottledMessageAlert({
                    senderId: String(sender),
                    senderName: senderUser?.name || 'Student',
                    recipientId: String(receiver),
                    content: String(content),
                    baseUrl: getRequestBaseUrl(req),
                });
            }
        } catch (notifyErr) {
            console.error('[Student Controller] sendStudentMessage notification error:', notifyErr);
        }

        res.status(201).json({ message: 'Message sent successfully', newMessage });
    } catch (error) {
        console.error(chalk.red('[Student Controller] sendStudentMessage error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};
