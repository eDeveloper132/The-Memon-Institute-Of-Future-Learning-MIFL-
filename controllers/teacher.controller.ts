import type { Request, Response } from 'express';
import { User } from '../schemas/models/user.model.js';
import { Class } from '../schemas/models/class.model.js';
import { Attendance } from '../schemas/models/attendance.model.js';
import { Course } from '../schemas/models/course.model.js';
import { Exam, Grade } from '../schemas/models/exam.model.js';
import { Assignment, Submission } from '../schemas/models/assignment.model.js';
import { Quiz } from '../schemas/models/quiz.model.js';
import { Material } from '../schemas/models/material.model.js';
import { ActivityTime } from '../schemas/models/activityTime.model.js';
import { Message } from '../schemas/models/message.model.js';
import { Notice } from '../schemas/models/notice.model.js';
import { NotificationService } from '../services/notification.service.js';
import { getPortalBaseUrl } from '../services/mail.service.js';
import { sanityService, isSafeAssetUrl } from '../services/sanity.service.js';
import { canDirectMessage } from '../services/messaging.service.js';
import {
    isAttendanceDateAllowedForCourse,
    computeCourseAttendancePerformance,
    validateCurriculumForCourseSchedule,
} from '../services/courseSchedule.service.js';
import { calculateLetterGrade } from '../services/grading.service.js';
import mongoose from 'mongoose';
import chalk from 'chalk';

const VALID_ATTENDANCE_STATUSES = new Set(['present', 'absent', 'late', 'excused']);
const VALID_MATERIAL_TYPES = new Set(['pdf', 'doc', 'video', 'link', 'other']);
const VIDEO_URL_EXT_REGEX = /\.(mp4|webm|ogv|mov|m4v)(\?|#|$)/i;

export function inferMaterialType(
    explicitType?: unknown,
    fileUrl?: unknown,
    link?: unknown
): 'pdf' | 'doc' | 'video' | 'link' | 'other' {
    const fileStr = typeof fileUrl === 'string' ? fileUrl.trim() : '';
    const linkStr = typeof link === 'string' ? link.trim() : '';

    // Always classify uploaded video files as 'video' so download controls are never rendered
    if (fileStr && VIDEO_URL_EXT_REGEX.test(fileStr)) {
        return 'video';
    }

    const normalized = typeof explicitType === 'string' ? explicitType.trim().toLowerCase() : '';
    if (VALID_MATERIAL_TYPES.has(normalized)) {
        return normalized as 'pdf' | 'doc' | 'video' | 'link' | 'other';
    }

    if (fileStr) {
        if (/\.pdf(\?|#|$)/i.test(fileStr)) return 'pdf';
        if (/\.(doc|docx)(\?|#|$)/i.test(fileStr)) return 'doc';
        return 'other';
    }

    if (linkStr) {
        if (VIDEO_URL_EXT_REGEX.test(linkStr)) return 'video';
        return 'link';
    }

    return 'other';
}
const MAX_ACTIVITY_DURATION_MS = 24 * 60 * 60 * 1000;
const MAX_ACTIVITY_NAME_LENGTH = 200;
const ACTIVITY_DURATION_REGEX = /^(\d{2}):([0-5]\d):([0-5]\d)$/;

function formatDurationMs(ms: number): string {
    const totalSec = Math.max(0, Math.floor(ms / 1000));
    const hh = Math.floor(totalSec / 3600);
    const mm = Math.floor((totalSec % 3600) / 60);
    const ss = totalSec % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function parseDurationStringToMs(raw: unknown): { ok: true; duration: string; seconds: number } | { ok: false; message: string } {
    if (typeof raw !== 'string') {
        return { ok: false, message: 'Duration must be formatted as HH:MM:SS' };
    }
    const trimmed = raw.trim();
    const match = ACTIVITY_DURATION_REGEX.exec(trimmed);
    if (!match) {
        return { ok: false, message: 'Duration must be formatted as HH:MM:SS with valid minutes and seconds (00-59)' };
    }
    const hh = parseInt(match[1] ?? '0', 10);
    const mm = parseInt(match[2] ?? '0', 10);
    const ss = parseInt(match[3] ?? '0', 10);
    const seconds = hh * 3600 + mm * 60 + ss;
    if (seconds * 1000 > MAX_ACTIVITY_DURATION_MS) {
        return { ok: false, message: 'Duration must be between 1ms and 24 hours' };
    }
    return { ok: true, duration: trimmed, seconds };
}

function getRequestBaseUrl(req: any): string {
    const protocol = String(req.headers?.['x-forwarded-proto'] || req.protocol || 'https');
    return getPortalBaseUrl(req.get?.('host'), protocol);
}

function parseLimit(raw: unknown, defaultLimit = 100, maxLimit = 250): number {
    const n = parseInt(String(raw || ''), 10);
    if (Number.isNaN(n) || n <= 0) return defaultLimit;
    return Math.min(n, maxLimit);
}

/**
 * Shared resource-level authorization helper for teacher targets (class, course, optional batch).
 * Prevents teachers from querying, mutating, or notifying cohorts they do not own,
 * and rejects invalid/unknown batch IDs without silently widening the roster.
 */
async function authorizeTeacherTarget(
    req: any,
    params: { classId?: string; courseId?: string; batch?: string }
): Promise<
    | { ok: true; rosterIds: Set<string>; classDoc?: any; courseDoc?: any; matchedBatch?: any }
    | { ok: false; status: number; message: string }
> {
    const teacherId = String(req.user.id);
    const isAdmin = req.user.role === 'admin';
    const rosterIds = new Set<string>();
    let classDoc: any = null;
    let courseDoc: any = null;
    let matchedBatch: any = null;

    if (!params.classId && !params.courseId) {
        return { ok: false, status: 400, message: 'A valid class or course target is required' };
    }

    if (params.classId) {
        if (!mongoose.Types.ObjectId.isValid(String(params.classId))) {
            return { ok: false, status: 400, message: 'Invalid class ID' };
        }
        classDoc = await Class.findById(params.classId).select('name classTeacher students batches');
        if (!classDoc) {
            return { ok: false, status: 404, message: 'Class not found' };
        }
        if (!isAdmin && String(classDoc.classTeacher) !== teacherId) {
            return { ok: false, status: 403, message: 'You are not assigned as teacher for this class' };
        }
    }

    if (params.courseId) {
        if (!mongoose.Types.ObjectId.isValid(String(params.courseId))) {
            return { ok: false, status: 400, message: 'Invalid course ID' };
        }
        courseDoc = await Course.findById(params.courseId).select('title teacher enrolledStudents batches startDate endDate scheduleDays');
        if (!courseDoc) {
            return { ok: false, status: 404, message: 'Course not found' };
        }
        if (!isAdmin && String(courseDoc.teacher) !== teacherId) {
            return { ok: false, status: 403, message: 'You are not assigned as instructor for this course' };
        }
    }

    if (params.batch) {
        const batchKey = String(params.batch);
        const searchSource = courseDoc || classDoc;
        const batches = Array.isArray(searchSource?.batches) ? searchSource.batches : [];
        matchedBatch = batches.find(
            (b: any) => String(b._id) === batchKey || (b.name && String(b.name) === batchKey)
        );
        if (!matchedBatch) {
            return { ok: false, status: 400, message: 'Selected batch does not belong to the chosen class or course' };
        }
        matchedBatch.students?.forEach((sid: any) => rosterIds.add(String(sid)));
    } else {
        if (classDoc) {
            classDoc.students?.forEach((sid: any) => rosterIds.add(String(sid)));
            classDoc.batches?.forEach((b: any) => b.students?.forEach((sid: any) => rosterIds.add(String(sid))));
        }
        if (courseDoc) {
            courseDoc.enrolledStudents?.forEach((sid: any) => rosterIds.add(String(sid)));
            courseDoc.batches?.forEach((b: any) => b.students?.forEach((sid: any) => rosterIds.add(String(sid))));
        }
    }

    return { ok: true, rosterIds, classDoc, courseDoc, matchedBatch };
}

/**
 * Resolve recipient student IDs for notifications.
 * IMPORTANT: When `batch` is explicitly provided, NEVER silently widen to all offering students if batch is invalid/empty.
 */
export async function resolveTargetStudents(params: {
    classId?: string;
    courseId?: string;
    batch?: string;
}): Promise<{ studentIds: string[]; className?: string; courseTitle?: string; invalidBatch?: boolean }> {
    const ids = new Set<string>();
    let className: string | undefined;
    let courseTitle: string | undefined;
    const batchRequested = Boolean(params.batch && String(params.batch).trim().length > 0);
    let batchMatched = false;

    if (params.classId) {
        const cls: any = await Class.findById(params.classId).select('name students batches');
        if (cls) {
            className = cls.name;
            if (batchRequested) {
                const matchedBatch = Array.isArray(cls.batches)
                    ? cls.batches.find((b: any) => b.name === params.batch || String(b._id) === String(params.batch))
                    : null;
                if (matchedBatch) {
                    batchMatched = true;
                    matchedBatch.students?.forEach((sid: any) => ids.add(String(sid)));
                }
            } else {
                cls.students?.forEach((sid: any) => ids.add(String(sid)));
                cls.batches?.forEach((b: any) => b.students?.forEach((sid: any) => ids.add(String(sid))));
            }
        }
    }

    if (params.courseId) {
        const courseDoc: any = await Course.findById(params.courseId).select('title enrolledStudents batches');
        if (courseDoc) {
            courseTitle = courseDoc.title;
            if (!params.classId) {
                if (batchRequested) {
                    const matchedBatch = Array.isArray(courseDoc.batches)
                        ? courseDoc.batches.find((b: any) => b.name === params.batch || String(b._id) === String(params.batch))
                        : null;
                    if (matchedBatch) {
                        batchMatched = true;
                        matchedBatch.students?.forEach((sid: any) => ids.add(String(sid)));
                    }
                } else {
                    courseDoc.enrolledStudents?.forEach((sid: any) => ids.add(String(sid)));
                    courseDoc.batches?.forEach((b: any) => b.students?.forEach((sid: any) => ids.add(String(sid))));
                }
            }
        }
    }

    const result: { studentIds: string[]; className?: string; courseTitle?: string; invalidBatch?: boolean } = {
        studentIds: Array.from(ids),
    };
    if (className) result.className = className;
    if (courseTitle) result.courseTitle = courseTitle;
    if (batchRequested && !batchMatched) result.invalidBatch = true;
    return result;
}

/**
 * Teacher Dashboard Stats
 */
export const getDashboardStats = async (req: any, res: Response) => {
    try {
        const teacherId = String(req.user.id);

        const [classes, courses, teacherAssignments] = await Promise.all([
            Class.find({ classTeacher: teacherId }).select('_id students batches'),
            Course.find({ teacher: teacherId }).select('_id enrolledStudents batches'),
            Assignment.find({ teacher: teacherId, isArchived: { $ne: true } }).select('_id'),
        ]);

        const classesCount = classes.length;
        const coursesCount = courses.length;

        const studentIds = new Set<string>();
        classes.forEach((cls) => {
            cls.students?.forEach((id) => studentIds.add(String(id)));
            cls.batches?.forEach((b) => b.students?.forEach((id) => studentIds.add(String(id))));
        });
        courses.forEach((crs) => {
            crs.enrolledStudents?.forEach((id) => studentIds.add(String(id)));
            crs.batches?.forEach((b) => b.students?.forEach((id) => studentIds.add(String(id))));
        });
        const totalStudents = studentIds.size;

        const assignmentIds = teacherAssignments.map((a) => a._id);
        const courseIds = courses.map((c) => c._id);
        const todayStart = new Date();
        todayStart.setHours(0, 0, 0, 0);

        const [pendingSubmissions, upcomingExams] = await Promise.all([
            assignmentIds.length > 0
                ? Submission.countDocuments({
                    assignment: { $in: assignmentIds },
                    status: { $in: ['submitted', 'late'] },
                })
                : Promise.resolve(0),
            courseIds.length > 0
                ? Exam.countDocuments({
                    course: { $in: courseIds },
                    date: { $gte: todayStart },
                })
                : Promise.resolve(0),
        ]);

        res.status(200).json({
            classesCount,
            coursesCount,
            totalStudents,
            pendingGrading: pendingSubmissions,
            upcomingExams,
            avgFeedback: null,
        });
    } catch (error: any) {
        console.error(chalk.red('Get Dashboard Stats error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Activity Time Management
 */
export const saveActivityTime = async (req: any, res: Response) => {
    try {
        const { studentId, targetType, targetId, activityName, duration, durationMs } = req.body;

        if (!['class', 'course'].includes(targetType)) {
            return res.status(400).json({ message: 'Invalid targetType; must be class or course' });
        }
        const trimmedName = typeof activityName === 'string' ? activityName.trim() : '';
        if (!trimmedName) {
            return res.status(400).json({ message: 'Activity name is required' });
        }
        if (trimmedName.length > MAX_ACTIVITY_NAME_LENGTH) {
            return res.status(400).json({ message: `Activity name must be at most ${MAX_ACTIVITY_NAME_LENGTH} characters` });
        }
        const parsedMs = Number(durationMs);
        if (!Number.isFinite(parsedMs) || parsedMs <= 0 || parsedMs > MAX_ACTIVITY_DURATION_MS) {
            return res.status(400).json({ message: 'Duration must be between 1ms and 24 hours' });
        }

        let finalDuration = formatDurationMs(parsedMs);
        if (duration !== undefined && duration !== null && String(duration).trim() !== '') {
            const parsedDuration = parseDurationStringToMs(duration);
            if (!parsedDuration.ok) {
                return res.status(400).json({ message: parsedDuration.message });
            }
            if (Math.floor(parsedMs / 1000) !== parsedDuration.seconds) {
                return res.status(400).json({ message: 'Duration string does not match durationMs' });
            }
            finalDuration = parsedDuration.duration;
        }

        const auth = await authorizeTeacherTarget(
            req,
            targetType === 'class' ? { classId: targetId } : { courseId: targetId }
        );
        if (!auth.ok) {
            return res.status(auth.status).json({ message: auth.message });
        }
        if (!studentId || !auth.rosterIds.has(String(studentId))) {
            return res.status(403).json({ message: 'Selected student does not belong to this class or course' });
        }

        const activityTime = await ActivityTime.create({
            student: studentId,
            teacher: req.user.id,
            targetType,
            targetId,
            activityName: trimmedName,
            duration: finalDuration,
            durationMs: parsedMs,
        });

        await activityTime.populate('student', 'name');
        const doc: any = typeof activityTime.toObject === 'function' ? activityTime.toObject() : { ...activityTime };
        doc.targetName = targetType === 'class'
            ? (auth.classDoc?.name || 'Unknown Class')
            : (auth.courseDoc?.title || 'Unknown Course');

        res.status(201).json({ message: 'Activity time saved', activityTime: doc });
    } catch (error) {
        console.error(chalk.red('[Teacher Controller] saveActivityTime error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getActivityTimes = async (req: any, res: Response) => {
    try {
        const activities = await ActivityTime.find({ teacher: req.user.id })
            .populate('student', 'name')
            .sort({ createdAt: -1 })
            .limit(50);
        
        const populatedActivities = await Promise.all(activities.map(async (act) => {
            const doc: any = act.toObject();
            if (act.targetType === 'class') {
                const cls = await Class.findById(act.targetId).select('name');
                doc.targetName = cls?.name || 'Unknown Class';
            } else {
                const crs = await Course.findById(act.targetId).select('title');
                doc.targetName = crs?.title || 'Unknown Course';
            }
            return doc;
        }));

        res.status(200).json({ activities: populatedActivities });
    } catch (error) {
        console.error(chalk.red('[Teacher Controller] getActivityTimes error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const updateActivityTime = async (req: any, res: Response) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(String(id))) {
            return res.status(400).json({ message: 'Invalid activity ID' });
        }

        const { activityName, duration, durationMs } = req.body;
        const trimmedName = typeof activityName === 'string' ? activityName.trim() : '';
        if (!trimmedName) {
            return res.status(400).json({ message: 'Activity name is required' });
        }
        if (trimmedName.length > MAX_ACTIVITY_NAME_LENGTH) {
            return res.status(400).json({ message: `Activity name must be at most ${MAX_ACTIVITY_NAME_LENGTH} characters` });
        }

        let parsedDuration: { ok: true; duration: string; seconds: number } | null = null;
        if (duration !== undefined && duration !== null && String(duration).trim() !== '') {
            const check = parseDurationStringToMs(duration);
            if (!check.ok) {
                return res.status(400).json({ message: check.message });
            }
            parsedDuration = check;
        }

        const hasExplicitMs = durationMs !== undefined && durationMs !== null && durationMs !== '';
        const parsedMs = hasExplicitMs
            ? Number(durationMs)
            : (parsedDuration ? parsedDuration.seconds * 1000 : NaN);

        if (!Number.isFinite(parsedMs) || parsedMs <= 0 || parsedMs > MAX_ACTIVITY_DURATION_MS) {
            return res.status(400).json({ message: 'Duration must be between 1ms and 24 hours' });
        }
        if (parsedDuration && Math.floor(parsedMs / 1000) !== parsedDuration.seconds) {
            return res.status(400).json({ message: 'Duration string does not match durationMs' });
        }

        const finalDuration = parsedDuration ? parsedDuration.duration : formatDurationMs(parsedMs);

        const activity = await ActivityTime.findOneAndUpdate(
            { _id: id, teacher: req.user.id },
            { activityName: trimmedName, duration: finalDuration, durationMs: parsedMs },
            { new: true, runValidators: true }
        ).populate('student', 'name');

        if (!activity) return res.status(404).json({ message: 'Activity not found or unauthorized' });

        const doc: any = activity.toObject();
        if (activity.targetType === 'class') {
            const cls = await Class.findById(activity.targetId).select('name');
            doc.targetName = cls?.name || 'Unknown Class';
        } else {
            const crs = await Course.findById(activity.targetId).select('title');
            doc.targetName = crs?.title || 'Unknown Course';
        }

        res.status(200).json({ message: 'Activity time updated', activityTime: doc });
    } catch (error) {
        console.error(chalk.red('[Teacher Controller] updateActivityTime error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const deleteActivityTime = async (req: any, res: Response) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(String(id))) {
            return res.status(400).json({ message: 'Invalid activity ID' });
        }

        const activity = await ActivityTime.findOneAndDelete({ _id: id, teacher: req.user.id });
        
        if (!activity) return res.status(404).json({ message: 'Activity not found or unauthorized' });

        res.status(200).json({ message: 'Activity time deleted' });
    } catch (error) {
        console.error(chalk.red('[Teacher Controller] deleteActivityTime error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Curriculum Management
 */
export const updateCourseCurriculum = async (req: any, res: Response) => {
    try {
        const { id } = req.params;
        const { outline, curriculumSections } = req.body;

        console.log(chalk.blue(`[Curriculum Debug] Updating course ${id}...`));
        console.log(chalk.gray(`[Curriculum Debug] Body: ${JSON.stringify(req.body).substring(0, 500)}...`));

        const course = await Course.findById(id);
        if (!course) return res.status(404).json({ message: 'Course not found' });

        // Authorization check
        if (String(course.teacher) !== req.user.id && req.user.role !== 'admin') {
            return res.status(403).json({ message: 'Unauthorized' });
        }

        // Lock check
        if (course.curriculumLocked && req.user.role !== 'admin') {
            return res.status(403).json({ message: 'Curriculum is locked for modification' });
        }

        // Enforce course tag days (MWF / TTS / Daily) and optional start/end schedule window
        const scheduleValidation = validateCurriculumForCourseSchedule(course, curriculumSections);
        if (!scheduleValidation.ok) {
            return res.status(400).json({
                message: scheduleValidation.message || 'Curriculum does not match course tag days',
                violations: scheduleValidation.violations,
            });
        }

        course.outline = outline;
        course.curriculumSections = curriculumSections;
        await course.save();

        res.status(200).json({ message: 'Curriculum updated successfully', course });
    } catch (error: any) {
        console.error(chalk.red('[Teacher Controller] updateCourseCurriculum error:'), error);
        res.status(500).json({ 
            message: 'Internal server error', 
            details: error.message,
            validationErrors: error.errors ? Object.keys(error.errors).map(k => error.errors[k].message) : null
        });
    }
};

export const updateClassCurriculum = async (req: any, res: Response) => {
    try {
        const { id } = req.params;
        const { classOutline, classCurriculumSections } = req.body;

        console.log(chalk.blue(`[Curriculum Debug] Updating class ${id}...`));

        const selectedClass = await Class.findById(id);
        if (!selectedClass) return res.status(404).json({ message: 'Class not found' });

        // Authorization check
        if (String(selectedClass.classTeacher) !== req.user.id && req.user.role !== 'admin') {
            return res.status(403).json({ message: 'Unauthorized' });
        }

        // Lock check
        if (selectedClass.classCurriculumLocked && req.user.role !== 'admin') {
            return res.status(403).json({ message: 'Class curriculum is locked for modification' });
        }

        selectedClass.classOutline = classOutline;
        selectedClass.classCurriculumSections = classCurriculumSections;
        await selectedClass.save();

        res.status(200).json({ message: 'Class curriculum updated successfully', class: selectedClass });
    } catch (error: any) {
        console.error(chalk.red('[Teacher Controller] updateClassCurriculum error:'), error);
        res.status(500).json({ 
            message: 'Internal server error', 
            details: error.message,
            validationErrors: error.errors ? Object.keys(error.errors).map(k => error.errors[k].message) : null
        });
    }
};

/**
 * Attendance Logic
 */
export const getTeacherCourses = async (req: any, res: Response) => {
    try {
        const teacherId = req.user.id;
        const courses = await Course.find({ teacher: teacherId })
            .select('title batches outline curriculumSections curriculumLocked startDate endDate scheduleDays');
        res.status(200).json({ courses });
    } catch (error: any) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getTeacherClasses = async (req: any, res: Response) => {
    try {
        const teacherId = req.user.id;
        
        // 1. Find classes where they are the primary class teacher
        const classesAsHead = await Class.find({ classTeacher: teacherId })
            .select('name section gradeLevel students classOutline classCurriculumSections classCurriculumLocked');
        
        // 2. Find all students taught by this teacher in any course
        const courses = await Course.find({ teacher: teacherId }).select('enrolledStudents');
        const enrolledStudentIds = courses.reduce((acc: any[], c: any) => [...acc, ...c.enrolledStudents], []);
        
        // 3. Find the classes of those students
        const students = await User.find({ _id: { $in: enrolledStudentIds }, currentClass: { $exists: true } }).select('currentClass');
        const classIdsFromCourses = students.map(s => s.currentClass?.toString());
        
        // 4. Merge and fetch full class details
        const allRelevantClassIds = new Set([
            ...classesAsHead.map(c => c._id.toString()),
            ...classIdsFromCourses.filter(id => !!id) as string[]
        ]);
        
        const allClasses = await Class.find({ _id: { $in: Array.from(allRelevantClassIds) } })
            .select('name section gradeLevel students classOutline classCurriculumSections classCurriculumLocked');

        res.status(200).json({ classes: allClasses });
    } catch (error: any) {
        console.error(chalk.red('[Teacher Controller] getTeacherClasses error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getStudentSummary = async (req: any, res: Response) => {
    try {
        const { studentId } = req.params;
        const teacherId = String(req.user.id);

        if (!mongoose.Types.ObjectId.isValid(String(studentId))) {
            return res.status(400).json({ message: 'Invalid student ID' });
        }

        // Verify teacher has access to this student across ALL canonical rosters (class, class batches, course, course batches)
        const [teacherClasses, teacherCourses] = await Promise.all([
            Class.find({ classTeacher: teacherId }).select('_id students batches'),
            Course.find({ teacher: teacherId }).select('_id enrolledStudents batches'),
        ]);

        const allowedStudentIds = new Set<string>();
        teacherClasses.forEach((cls) => {
            cls.students?.forEach((id) => allowedStudentIds.add(String(id)));
            cls.batches?.forEach((b) => b.students?.forEach((id) => allowedStudentIds.add(String(id))));
        });
        teacherCourses.forEach((crs) => {
            crs.enrolledStudents?.forEach((id) => allowedStudentIds.add(String(id)));
            crs.batches?.forEach((b) => b.students?.forEach((id) => allowedStudentIds.add(String(id))));
        });

        if (!allowedStudentIds.has(String(studentId)) && req.user.role !== 'admin') {
            return res.status(403).json({ message: 'Not authorized to view this student' });
        }

        const [student, attendance, results, submissions] = await Promise.all([
            User.findById(studentId).select('name email phoneNumber currentClass profilePicture'),
            Attendance.find({ student: studentId }).sort({ date: -1 }).limit(200),
            Grade.find({ student: studentId })
                .populate({ path: 'exam', populate: { path: 'course', select: 'title' } })
                .sort({ createdAt: -1 })
                .limit(20),
            Submission.find({ student: studentId })
                .populate('assignment', 'title maxPoints dueDate')
                .sort({ submittedAt: -1 })
                .limit(20),
        ]);

        if (!student) {
            return res.status(404).json({ message: 'Student not found' });
        }

        const present = attendance.filter((r) => r.status === 'present').length;
        const attendancePercentage = attendance.length ? `${((present / attendance.length) * 100).toFixed(0)}%` : 'N/A';

        res.status(200).json({
            student,
            attendancePercentage,
            attendanceRecords: attendance.length,
            recentGrades: results.slice(0, 5),
            submissions: submissions.slice(0, 5),
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Material & Asset Management
 */
export const uploadMaterialAsset = async (req: any, res: Response) => {
    try {
        if (!req.file) {
            return res.status(400).json({ message: 'No file uploaded' });
        }
        if (!sanityService.isConfigured()) {
            return res.status(503).json({ message: 'Media storage service is not configured' });
        }

        const asset = await sanityService.uploadAsset(req.file.buffer, req.file.originalname, req.file.mimetype);
        const materialType = req.file.mimetype.startsWith('video/')
            ? 'video'
            : inferMaterialType(undefined, asset.url);

        res.status(201).json({ 
            url: asset.url,
            filename: req.file.originalname,
            contentType: req.file.mimetype,
            materialType,
        });
    } catch (error) {
        console.error(chalk.red('[Teacher Controller] uploadMaterialAsset error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getAttendanceStats = async (req: any, res: Response) => {
    try {
        const { classId, courseId, batchId } = req.query;
        const auth = await authorizeTeacherTarget(req, {
            classId: classId ? String(classId) : undefined,
            courseId: courseId ? String(courseId) : undefined,
            batch: batchId ? String(batchId) : undefined,
        } as any);
        if (!auth.ok) {
            return res.status(auth.status).json({ message: auth.message });
        }

        const query: Record<string, unknown> = {};
        if (classId) query.class = classId;
        if (courseId) query.course = courseId;
        if (batchId) query.batch = batchId;

        const studentIds = Array.from(auth.rosterIds);
        const allRecords = studentIds.length > 0 ? await Attendance.find(query) : [];

        if (auth.courseDoc) {
            const perf = computeCourseAttendancePerformance(auth.courseDoc, studentIds, allRecords as any);
            return res.status(200).json({
                totalStudents: studentIds.length,
                avgAttendance: perf.avgAttendance,
                atRiskCount: perf.atRiskCount,
                hasRecords: perf.hasRecords,
                scheduleDays: perf.scheduleDays,
                scheduleDaysLabel: perf.scheduleDaysLabel,
                expectedScheduledSessions: perf.expectedScheduledSessions,
                conductedScheduledSessions: perf.conductedScheduledSessions,
                studentPercentages: perf.studentStats,
            });
        }

        const studentStats = studentIds.map((sid) => {
            const studentRecords = allRecords.filter((r) => String(r.student) === sid);
            if (studentRecords.length === 0) {
                return { sid, percentage: null as number | null, hasRecords: false, totalSessions: 0 };
            }
            const present = studentRecords.filter((r) => r.status === 'present').length;
            const percentage = Math.round((present / studentRecords.length) * 100);
            return { sid, percentage, hasRecords: true, totalSessions: studentRecords.length };
        });

        const withRecords = studentStats.filter((s) => s.hasRecords && s.percentage !== null);
        const avgAttendance = withRecords.length > 0
            ? `${Math.round(withRecords.reduce((acc, s) => acc + (s.percentage || 0), 0) / withRecords.length)}%`
            : 'N/A';

        const atRiskCount = withRecords.filter((s) => (s.percentage ?? 100) < 75).length;

        res.status(200).json({
            totalStudents: studentIds.length,
            avgAttendance,
            atRiskCount,
            hasRecords: allRecords.length > 0,
            studentPercentages: studentStats,
        });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getAttendanceData = async (req: any, res: Response) => {
    try {
        const { classId, courseId, batchId, date } = req.query;
        const auth = await authorizeTeacherTarget(req, {
            classId: classId ? String(classId) : undefined,
            courseId: courseId ? String(courseId) : undefined,
            batch: batchId ? String(batchId) : undefined,
        } as any);
        if (!auth.ok) {
            return res.status(auth.status).json({ message: auth.message });
        }

        const queryDate = date ? new Date(String(date)) : new Date();
        if (Number.isNaN(queryDate.getTime())) {
            return res.status(400).json({ message: 'Invalid attendance date' });
        }
        queryDate.setHours(0, 0, 0, 0);

        const rosterIds = Array.from(auth.rosterIds);
        const students = rosterIds.length > 0
            ? await User.find({ _id: { $in: rosterIds } }).select('name email')
            : [];

        const recordFilter: Record<string, unknown> = {
            ...(classId ? { class: classId } : { course: courseId }),
            ...(batchId ? { batch: batchId } : {}),
            date: {
                $gte: queryDate,
                $lt: new Date(queryDate.getTime() + 24 * 60 * 60 * 1000),
            },
        };
        const records = await Attendance.find(recordFilter);
        const attendanceLock = auth.courseDoc
            ? isAttendanceDateAllowedForCourse(auth.courseDoc, date ? String(date) : queryDate)
            : { allowed: true, status: 'unscheduled', startDate: null, endDate: null, scheduleDays: null, scheduleDaysLabel: null, message: null };

        res.status(200).json({
            students,
            records,
            attendanceLock,
        });
    } catch (error: any) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const markAttendance = async (req: any, res: Response) => {
    try {
        const { classId, courseId, batchId, attendanceData, date } = req.body;
        const recordedBy = req.user.id;

        const auth = await authorizeTeacherTarget(req, {
            classId: classId ? String(classId) : undefined,
            courseId: courseId ? String(courseId) : undefined,
            batch: batchId ? String(batchId) : undefined,
        } as any);
        if (!auth.ok) {
            return res.status(auth.status).json({ message: auth.message });
        }

        if (!Array.isArray(attendanceData) || attendanceData.length === 0) {
            return res.status(400).json({ message: 'attendanceData must be a non-empty array' });
        }

        const dateObj = date ? new Date(date) : new Date();
        if (Number.isNaN(dateObj.getTime())) {
            return res.status(400).json({ message: 'Invalid attendance date' });
        }
        dateObj.setHours(0, 0, 0, 0);

        if (auth.courseDoc) {
            const windowCheck = isAttendanceDateAllowedForCourse(
                auth.courseDoc,
                date ? String(date) : dateObj
            );
            if (!windowCheck.allowed) {
                return res.status(400).json({
                    message: windowCheck.message || 'Attendance cannot be marked outside the course schedule window',
                    code: windowCheck.code,
                    startDate: windowCheck.startDate,
                    endDate: windowCheck.endDate,
                    scheduleDays: windowCheck.scheduleDays,
                });
            }
        }

        for (const item of attendanceData) {
            if (!item?.studentId || !auth.rosterIds.has(String(item.studentId))) {
                return res.status(403).json({ message: `Student ${item?.studentId || ''} is not enrolled in this target` });
            }
            if (!VALID_ATTENDANCE_STATUSES.has(String(item.status))) {
                return res.status(400).json({ message: `Invalid attendance status: ${item.status}` });
            }
        }

        const operations = attendanceData.map((item: any) => ({
            updateOne: {
                filter: {
                    student: item.studentId,
                    ...(classId ? { class: classId } : { course: courseId }),
                    ...(batchId ? { batch: batchId } : {}),
                    date: dateObj,
                },
                update: {
                    $set: {
                        status: item.status,
                        recordedBy,
                        ...(batchId ? { batch: batchId } : {}),
                    },
                },
                upsert: true,
            },
        }));

        await Attendance.bulkWrite(operations);

        // Notify relevant class/course room only (never global io.emit)
        const room = classId ? `class:${classId}` : courseId ? `course:${courseId}` : undefined;
        if (room) {
            await NotificationService.broadcast({
                type: 'ACADEMIC',
                title: 'Attendance Recorded',
                content: `Attendance for ${dateObj.toLocaleDateString()} has been recorded.`,
                data: { id: classId || courseId },
                room,
            });
        }

        // Notify absent or late students AND their linked parents (Vercel-safe awaited)
        try {
            const flagged = (attendanceData || []).filter(
                (item: any) => item.status === 'absent' || item.status === 'late'
            );
            if (flagged.length > 0) {
                const flaggedIds = flagged.map((item: any) => item.studentId);
                const [students, classDoc, courseDoc] = await Promise.all([
                    User.find({ _id: { $in: flaggedIds } }).select('_id name parent'),
                    classId ? Class.findById(classId).select('name') : Promise.resolve(null),
                    courseId ? Course.findById(courseId).select('title') : Promise.resolve(null),
                ]);

                const studentMap = new Map(students.map((s) => [String(s._id), s]));
                const courseOrClass = (classDoc as any)?.name || (courseDoc as any)?.title;
                const baseUrl = getRequestBaseUrl(req);
                const dateIso = dateObj.toISOString();
                const tasks: Promise<unknown>[] = [];

                for (const item of flagged) {
                    const student = studentMap.get(String(item.studentId));
                    if (!student) continue;
                    const statusLabel = item.status === 'late' ? 'Late' : 'Absent';

                    tasks.push(
                        NotificationService.send({
                            recipient: student._id as any,
                            type: 'ACADEMIC',
                            title: `Attendance Alert: Marked ${statusLabel}`,
                            content: `You were marked ${statusLabel.toLowerCase()} on ${dateObj.toLocaleDateString()}${courseOrClass ? ` (${courseOrClass})` : ''}.`,
                            data: {
                                template: 'attendance',
                                status: item.status,
                                studentName: student.name,
                                date: dateIso,
                                courseOrClass,
                                isParent: false,
                                baseUrl,
                            },
                            priority: item.status === 'absent' ? 'high' : 'medium',
                        })
                    );

                    if (student.parent) {
                        tasks.push(
                            NotificationService.send({
                                recipient: student.parent as any,
                                type: 'ACADEMIC',
                                title: `Child Attendance Alert: ${student.name} (${statusLabel})`,
                                content: `Your child ${student.name} was marked ${statusLabel.toLowerCase()} on ${dateObj.toLocaleDateString()}${courseOrClass ? ` (${courseOrClass})` : ''}.`,
                                data: {
                                    template: 'attendance',
                                    status: item.status,
                                    childName: student.name,
                                    date: dateIso,
                                    courseOrClass,
                                    isParent: true,
                                    baseUrl,
                                },
                                priority: item.status === 'absent' ? 'high' : 'medium',
                            })
                        );
                    }
                }

                await Promise.allSettled(tasks);
            }
        } catch (notifyErr) {
            console.error('[Teacher Controller] markAttendance notification error:', notifyErr);
        }

        res.status(200).json({ message: 'Attendance recorded successfully' });
    } catch (error: any) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Assignment Management
 */
export const createAssignment = async (req: any, res: Response) => {
    try {
        const { title, description, course, class: classId, batch, dueDate, maxPoints } = req.body;

        const auth = await authorizeTeacherTarget(req, {
            classId: classId ? String(classId) : undefined,
            courseId: course ? String(course) : undefined,
            batch: batch ? String(batch) : undefined,
        } as any);
        if (!auth.ok) {
            return res.status(auth.status).json({ message: auth.message });
        }

        const parsedPoints = Number(maxPoints ?? 100);
        if (!Number.isFinite(parsedPoints) || parsedPoints <= 0) {
            return res.status(400).json({ message: 'maxPoints must be a positive number' });
        }

        const assignment = await Assignment.create({
            title: String(title || '').trim(),
            description: String(description || '').trim(),
            course,
            class: classId || undefined,
            batch: batch || undefined,
            teacher: req.user.id,
            dueDate,
            maxPoints: parsedPoints,
        });

        // Vercel-safe targeted notification to class/batch/course students (never widens on empty batch)
        try {
            const targetIds = Array.from(auth.rosterIds);
            if (targetIds.length > 0) {
                const baseUrl = getRequestBaseUrl(req);
                await NotificationService.sendToMany({
                    recipientIds: targetIds,
                    type: 'ACADEMIC',
                    title: `New Assignment: ${assignment.title}`,
                    content: `A new assignment "${assignment.title}" has been posted.`,
                    data: {
                        title: assignment.title,
                        course: auth.courseDoc?.title,
                        className: auth.classDoc?.name,
                        batch: batch || undefined,
                        dueDate: assignment.dueDate,
                        maxPoints: assignment.maxPoints,
                        description: assignment.description,
                        baseUrl,
                    },
                    priority: 'medium',
                    deliveryMode: 'bcc',
                    baseUrl,
                });
            }
        } catch (err) {
            console.error('[Teacher Controller] Assignment notification error:', err);
        }

        res.status(201).json({ message: 'Assignment created successfully', assignment });
    } catch (error) {
        console.error('[Teacher Controller] createAssignment error:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const updateAssignment = async (req: any, res: Response) => {
    try {
        const { id } = req.params;
        const { title, description, course, class: classId, batch, dueDate, maxPoints } = req.body;
        
        const assignment = await Assignment.findById(id);
        if (!assignment) return res.status(404).json({ message: 'Assignment not found' });
        if (String(assignment.teacher) !== req.user.id && req.user.role !== 'admin') {
            return res.status(403).json({ message: 'Unauthorized' });
        }

        const targetCourse = course || assignment.course;
        const targetClass = classId !== undefined ? classId : assignment.class;
        const targetBatch = batch !== undefined ? batch : assignment.batch;
        const auth = await authorizeTeacherTarget(req, {
            classId: targetClass ? String(targetClass) : undefined,
            courseId: targetCourse ? String(targetCourse) : undefined,
            batch: targetBatch ? String(targetBatch) : undefined,
        } as any);
        if (!auth.ok) {
            return res.status(auth.status).json({ message: auth.message });
        }

        if (maxPoints !== undefined) {
            const parsedPoints = Number(maxPoints);
            if (!Number.isFinite(parsedPoints) || parsedPoints <= 0) {
                return res.status(400).json({ message: 'maxPoints must be a positive number' });
            }
        }

        const updated = await Assignment.findByIdAndUpdate(id, {
            title,
            description,
            course: targetCourse,
            class: classId || undefined,
            batch: batch || undefined,
            dueDate,
            maxPoints,
        }, { new: true, runValidators: true });

        res.status(200).json({ message: 'Assignment updated successfully', assignment: updated });
    } catch (error) {
        console.error('[Teacher Controller] updateAssignment error:', error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const deleteAssignment = async (req: any, res: Response) => {
    try {
        const { id } = req.params;
        const assignment = await Assignment.findById(id);
        if (!assignment) return res.status(404).json({ message: 'Assignment not found' });
        if (String(assignment.teacher) !== req.user.id && req.user.role !== 'admin') {
            return res.status(403).json({ message: 'Unauthorized' });
        }

        // Preserve student work and grade history: archive instead of deleting when submissions exist
        const submissionCount = await Submission.countDocuments({ assignment: id });
        if (submissionCount > 0) {
            assignment.isArchived = true;
            await assignment.save();
            return res.status(200).json({
                message: `Assignment archived to preserve ${submissionCount} student submission(s) and grade history`,
                archived: true,
                assignment,
            });
        }

        await Assignment.findByIdAndDelete(id);
        res.status(200).json({ message: 'Assignment deleted successfully', archived: false });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getAssignments = async (req: any, res: Response) => {
    try {
        const includeArchived = req.query?.includeArchived === 'true';
        const limit = parseLimit(req.query?.limit, 100, 250);
        const query: Record<string, unknown> = { teacher: req.user.id };
        if (!includeArchived) query.isArchived = { $ne: true };

        const assignments = await Assignment.find(query)
            .populate('course', 'title batches')
            .populate('class', 'name')
            .sort({ createdAt: -1 })
            .limit(limit);
        res.status(200).json({ assignments });
    } catch (error: any) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getSubmissionsForAssignment = async (req: any, res: Response) => {
    try {
        const { id } = req.params;
        const assignment = await Assignment.findById(id);
        if (!assignment) return res.status(404).json({ message: 'Assignment not found' });
        
        if (String(assignment.teacher) !== req.user.id && req.user.role !== 'admin') {
            return res.status(403).json({ message: 'Unauthorized' });
        }

        const limit = parseLimit(req.query?.limit, 200, 500);
        const submissions = await Submission.find({ assignment: id })
            .populate('student', 'name email')
            .sort({ submittedAt: -1 })
            .limit(limit);
        res.status(200).json({ submissions });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const gradeSubmission = async (req: any, res: Response) => {
    try {
        const { submissionId } = req.params;
        const { grade, feedback } = req.body;

        if (!mongoose.Types.ObjectId.isValid(String(submissionId))) {
            return res.status(400).json({ message: 'Invalid submission ID' });
        }

        const existingSubmission = await Submission.findById(submissionId);
        if (!existingSubmission) return res.status(404).json({ message: 'Submission not found' });

        // Authorize assignment ownership BEFORE grading
        const assignmentDoc: any = await Assignment.findById(existingSubmission.assignment).populate('course', 'title');
        if (!assignmentDoc) return res.status(404).json({ message: 'Parent assignment not found' });
        if (String(assignmentDoc.teacher) !== String(req.user.id) && req.user.role !== 'admin') {
            return res.status(403).json({ message: 'Unauthorized: You do not own this assignment' });
        }

        // Validate numeric grade against assignment.maxPoints
        const numericGrade = Number(grade);
        const maxPoints = Number(assignmentDoc.maxPoints || 100);
        if (!Number.isFinite(numericGrade) || numericGrade < 0 || numericGrade > maxPoints) {
            return res.status(400).json({
                message: `Grade must be a valid number between 0 and ${maxPoints}`,
            });
        }

        const submission = await Submission.findByIdAndUpdate(
            submissionId,
            {
                grade: numericGrade,
                feedback: typeof feedback === 'string' ? feedback.trim() : undefined,
                status: 'graded',
                gradedBy: req.user.id,
            },
            { new: true, runValidators: true }
        );

        if (!submission) return res.status(404).json({ message: 'Submission not found' });

        // Notify student & linked parent with full grade details
        try {
            const studentDoc = await User.findById(submission.student).select('name parent');
            const assignmentTitle = assignmentDoc.title || 'Assignment';
            const courseTitle = (assignmentDoc.course as any)?.title;
            const baseUrl = getRequestBaseUrl(req);

            const tasks: Promise<unknown>[] = [
                NotificationService.send({
                    recipient: new mongoose.Types.ObjectId(submission.student) as any,
                    type: 'ACADEMIC',
                    title: `Assignment Graded: ${assignmentTitle}`,
                    content: `Your submission for "${assignmentTitle}" has been graded. Score: ${grade}${assignmentDoc?.maxPoints ? ` / ${assignmentDoc.maxPoints}` : ''}.`,
                    data: {
                        template: 'grade',
                        category: 'Assignment',
                        title: assignmentTitle,
                        course: courseTitle,
                        score: grade,
                        maxScore: assignmentDoc?.maxPoints,
                        feedback,
                        submissionId,
                        isParent: false,
                        baseUrl,
                    },
                    priority: 'medium'
                }),
            ];

            if (studentDoc?.parent) {
                tasks.push(
                    NotificationService.send({
                        recipient: studentDoc.parent as any,
                        type: 'ACADEMIC',
                        title: `Child Assignment Graded: ${studentDoc.name}`,
                        content: `${studentDoc.name}'s assignment "${assignmentTitle}" was graded: ${grade}${assignmentDoc?.maxPoints ? ` / ${assignmentDoc.maxPoints}` : ''}.`,
                        data: {
                            template: 'grade',
                            category: 'Assignment',
                            title: assignmentTitle,
                            course: courseTitle,
                            score: grade,
                            maxScore: assignmentDoc?.maxPoints,
                            feedback,
                            studentName: studentDoc.name,
                            isParent: true,
                            baseUrl,
                        },
                        priority: 'medium',
                    })
                );
            }

            await Promise.allSettled(tasks);
        } catch (notifyErr) {
            console.error('[Teacher Controller] gradeSubmission notification error:', notifyErr);
        }

        res.status(200).json({ message: 'Submission graded', submission });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Material Management
 */
export const uploadMaterial = async (req: any, res: Response) => {
    try {
        const { title, description, type, course, class: classId, batch, fileUrl, link } = req.body;
        const trimmedTitle = typeof title === 'string' ? title.trim() : '';
        if (!trimmedTitle) {
            return res.status(400).json({ message: 'Material title is required.' });
        }
        if (!course && !classId) {
            return res.status(400).json({ message: 'Material must be assigned to either a course or a class.' });
        }

        const auth = await authorizeTeacherTarget(req, {
            classId: classId ? String(classId) : undefined,
            courseId: course ? String(course) : undefined,
            batch: batch ? String(batch) : undefined,
        } as any);
        if (!auth.ok) {
            return res.status(auth.status).json({ message: auth.message });
        }

        const trimmedFileUrl = typeof fileUrl === 'string' ? fileUrl.trim() : '';
        const trimmedLink = typeof link === 'string' ? link.trim() : '';
        if (!trimmedFileUrl && !trimmedLink) {
            return res.status(400).json({ message: 'Please upload a file or provide a valid resource link.' });
        }
        if (trimmedFileUrl && !isSafeAssetUrl(trimmedFileUrl)) {
            return res.status(400).json({ message: 'Invalid or unsafe fileUrl' });
        }
        if (trimmedLink && !isSafeAssetUrl(trimmedLink)) {
            return res.status(400).json({ message: 'Invalid or unsafe external link URL' });
        }

        const resolvedType = inferMaterialType(type, trimmedFileUrl, trimmedLink);

        const materialPayload: Record<string, unknown> = {
            title: trimmedTitle,
            type: resolvedType,
            teacher: req.user.id,
        };
        if (typeof description === 'string') materialPayload.description = description.trim();
        if (course) materialPayload.course = course;
        if (classId) materialPayload.class = classId;
        if (trimmedFileUrl) materialPayload.fileUrl = trimmedFileUrl;
        if (trimmedLink) materialPayload.link = trimmedLink;

        const material: any = await Material.create(materialPayload);

        // Vercel-safe BCC notification to authorized target students
        try {
            const targetIds = Array.from(auth.rosterIds);
            if (targetIds.length > 0) {
                const baseUrl = getRequestBaseUrl(req);
                const isVideo = resolvedType === 'video';
                await NotificationService.sendToMany({
                    recipientIds: targetIds,
                    type: 'ACADEMIC',
                    title: isVideo ? `New Recorded Lecture: ${material.title}` : `New Study Material: ${material.title}`,
                    content: isVideo
                        ? `A new recorded video "${material.title}" has been posted to your Course Materials.`
                        : `New study material "${material.title}" has been uploaded.`,
                    data: {
                        title: material.title,
                        course: auth.courseDoc?.title,
                        className: auth.classDoc?.name,
                        description: material.description,
                        baseUrl,
                    },
                    priority: 'low',
                    deliveryMode: 'bcc',
                    baseUrl,
                });
            }
        } catch (err) {
            console.error('[Teacher Controller] Material notification error:', err);
        }

        res.status(201).json({ message: 'Material uploaded', material });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getMaterials = async (req: any, res: Response) => {
    try {
        const limit = parseLimit(req.query?.limit, 100, 250);
        const materials = await Material.find({ teacher: req.user.id })
            .populate('course', 'title')
            .populate('class', 'name')
            .sort({ createdAt: -1 })
            .limit(limit);
        res.status(200).json({ materials });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const updateMaterial = async (req: any, res: Response) => {
    try {
        const { id } = req.params;
        const material = await Material.findById(id);
        if (!material) return res.status(404).json({ message: 'Material not found' });
        if (String(material.teacher) !== req.user.id && req.user.role !== 'admin') {
            return res.status(403).json({ message: 'Unauthorized' });
        }

        const { title, description, type, course, class: classId, fileUrl, link } = req.body;
        if (course || classId) {
            const auth = await authorizeTeacherTarget(req, {
                classId: classId ? String(classId) : undefined,
                courseId: course ? String(course) : undefined,
            } as any);
            if (!auth.ok) {
                return res.status(auth.status).json({ message: auth.message });
            }
        }
        if (fileUrl && !isSafeAssetUrl(String(fileUrl))) {
            return res.status(400).json({ message: 'Invalid or unsafe fileUrl' });
        }
        if (link && !isSafeAssetUrl(String(link))) {
            return res.status(400).json({ message: 'Invalid or unsafe external link URL' });
        }

        const allowedUpdates: Record<string, unknown> = {};
        if (title !== undefined) allowedUpdates.title = String(title).trim();
        if (description !== undefined) allowedUpdates.description = String(description).trim();
        if (course !== undefined) allowedUpdates.course = course || undefined;
        if (classId !== undefined) allowedUpdates.class = classId || undefined;
        if (fileUrl !== undefined) allowedUpdates.fileUrl = fileUrl ? String(fileUrl).trim() : undefined;
        if (link !== undefined) allowedUpdates.link = link ? String(link).trim() : undefined;
        if (type !== undefined || fileUrl !== undefined || link !== undefined) {
            allowedUpdates.type = inferMaterialType(
                type !== undefined ? type : material.type,
                fileUrl !== undefined ? fileUrl : material.fileUrl,
                link !== undefined ? link : material.link
            );
        }

        const updated = await Material.findByIdAndUpdate(id, { $set: allowedUpdates }, { new: true, runValidators: true });
        res.status(200).json({ message: 'Material updated successfully', material: updated });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const deleteMaterial = async (req: any, res: Response) => {
    try {
        const { id } = req.params;
        const material = await Material.findById(id);
        if (!material) return res.status(404).json({ message: 'Material not found' });
        if (String(material.teacher) !== req.user.id && req.user.role !== 'admin') {
            return res.status(403).json({ message: 'Unauthorized' });
        }

        await Material.findByIdAndDelete(id);

        if (material.fileUrl) {
            const stillReferenced = await Material.exists({ fileUrl: material.fileUrl });
            if (!stillReferenced) {
                await sanityService.deleteAssetByUrl(material.fileUrl);
            }
        }

        res.status(200).json({ message: 'Material deleted successfully' });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Quiz Management
 */
export const createQuiz = async (req: any, res: Response) => {
    try {
        const { title, description, course, class: classId, batch, duration, startTime, questions, isActive } = req.body || {};

        const trimmedTitle = typeof title === 'string' ? title.trim() : '';
        if (!trimmedTitle) {
            return res.status(400).json({ message: 'Quiz title is required' });
        }
        if (!course) {
            return res.status(400).json({ message: 'Course is required' });
        }

        const auth = await authorizeTeacherTarget(req, {
            classId: classId ? String(classId) : undefined,
            courseId: String(course),
            batch: batch ? String(batch) : undefined,
        } as any);
        if (!auth.ok) {
            return res.status(auth.status).json({ message: auth.message });
        }

        if (classId && auth.classDoc && auth.courseDoc) {
            const { cohortMismatch } = resolveExamCohortIds({
                class: auth.classDoc,
                course: auth.courseDoc,
            });
            if (cohortMismatch) {
                return res.status(400).json({
                    message: 'Selected class has no students enrolled in the chosen course',
                });
            }
        }

        const parsedDuration = Number(duration);
        if (!Number.isFinite(parsedDuration) || parsedDuration <= 0) {
            return res.status(400).json({ message: 'Quiz duration must be a positive number of minutes' });
        }

        let parsedStartTime = new Date();
        if (startTime !== undefined && startTime !== null && String(startTime).trim() !== '') {
            parsedStartTime = new Date(startTime);
            if (Number.isNaN(parsedStartTime.getTime())) {
                return res.status(400).json({ message: 'A valid quiz startTime is required' });
            }
        }

        if (!Array.isArray(questions) || questions.length === 0) {
            return res.status(400).json({ message: 'Quiz must contain at least one question' });
        }
        for (let i = 0; i < questions.length; i++) {
            const q = questions[i];
            if (!q || typeof q.questionText !== 'string' || !q.questionText.trim()) {
                return res.status(400).json({ message: `Question #${i + 1} must have questionText` });
            }
            if (!Array.isArray(q.options) || q.options.length < 2) {
                return res.status(400).json({ message: `Question #${i + 1} must have at least 2 options` });
            }
            const ansIdx = Number(q.correctAnswer);
            if (!Number.isInteger(ansIdx) || ansIdx < 0 || ansIdx >= q.options.length) {
                return res.status(400).json({ message: `Question #${i + 1} has an invalid correctAnswer index` });
            }
        }

        const quizPayload: Record<string, unknown> = {
            title: trimmedTitle,
            course,
            duration: parsedDuration,
            startTime: parsedStartTime,
            questions,
            isActive: isActive !== false,
            teacher: req.user.id,
        };
        if (typeof description === 'string') quizPayload.description = description.trim();
        if (classId) quizPayload.class = classId;
        if (batch && String(batch).trim()) {
            quizPayload.batch = auth.matchedBatch?._id
                ? String(auth.matchedBatch._id)
                : String(batch).trim();
        }

        const quiz: any = await Quiz.create(quizPayload);

        // Vercel-safe BCC notification scoped to exact authorized target cohort
        try {
            let targetIds: string[];
            if (classId && auth.classDoc && auth.courseDoc && !batch) {
                const { eligibleIds } = resolveExamCohortIds({
                    class: auth.classDoc,
                    course: auth.courseDoc,
                });
                targetIds = Array.from(eligibleIds);
            } else if (classId && auth.classDoc && batch) {
                const classMembers = new Set<string>();
                auth.classDoc.students?.forEach((s: any) => classMembers.add(String(s)));
                auth.classDoc.batches?.forEach((b: any) => b.students?.forEach((s: any) => classMembers.add(String(s))));
                targetIds = Array.from(auth.rosterIds).filter((id) => classMembers.has(id));
            } else {
                targetIds = Array.from(auth.rosterIds);
            }
            if (targetIds.length > 0) {
                const baseUrl = getRequestBaseUrl(req);
                await NotificationService.sendToMany({
                    recipientIds: targetIds,
                    type: 'ACADEMIC',
                    title: `New Quiz Available: ${quiz.title}`,
                    content: `A new quiz "${quiz.title}" has been posted and is ready for you to attempt.`,
                    data: {
                        title: quiz.title,
                        course: auth.courseDoc?.title,
                        className: auth.classDoc?.name,
                        baseUrl,
                    },
                    priority: 'medium',
                    deliveryMode: 'bcc',
                    baseUrl,
                });
            }
        } catch (err) {
            console.error('[Teacher Controller] Quiz notification error:', err);
        }

        res.status(201).json({ message: 'Quiz created', quiz });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getQuizzes = async (req: any, res: Response) => {
    try {
        const quizzes = await Quiz.find({ teacher: req.user.id }).populate('course', 'title');
        res.status(200).json({ quizzes });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Resolve the exact eligible student cohort for an exam.
 * - If BOTH class and course are populated with students, enforce cohort intersection (class ∩ course)
 *   so an unrelated class cannot be attached to a course or expose non-course students.
 * - If class is set and course has no direct student roster (class-level subject template), use class members.
 * - If only course is set, use course members (including course batches).
 */
export function resolveExamCohortIds(exam: { class?: any; course?: any }): {
    eligibleIds: Set<string>;
    cohortMismatch: boolean;
} {
    const classIds = new Set<string>();
    const courseIds = new Set<string>();

    if (exam.class) {
        exam.class.students?.forEach((s: any) => classIds.add(String(s)));
        exam.class.batches?.forEach((b: any) => b.students?.forEach((s: any) => classIds.add(String(s))));
    }
    if (exam.course) {
        exam.course.enrolledStudents?.forEach((s: any) => courseIds.add(String(s)));
        exam.course.batches?.forEach((b: any) => b.students?.forEach((s: any) => courseIds.add(String(s))));
    }

    if (exam.class && exam.course) {
        if (courseIds.size > 0 && classIds.size > 0) {
            const intersection = new Set<string>();
            classIds.forEach((id) => {
                if (courseIds.has(id)) intersection.add(id);
            });
            return { eligibleIds: intersection, cohortMismatch: intersection.size === 0 };
        }
        return { eligibleIds: classIds, cohortMismatch: false };
    }

    if (exam.class) return { eligibleIds: classIds, cohortMismatch: false };
    return { eligibleIds: courseIds, cohortMismatch: false };
}

/**
 * Result & Exam Management
 */
export const createExam = async (req: any, res: Response) => {
    try {
        const {
            title,
            course: courseId,
            class: classId,
            type,
            date,
            maxMarks,
            passingMarks,
            weightage,
            description,
        } = req.body || {};

        if (!title || typeof title !== 'string' || !title.trim()) {
            return res.status(400).json({ message: 'Exam title is required' });
        }
        if (!courseId) {
            return res.status(400).json({ message: 'Course is required' });
        }

        const VALID_EXAM_TYPES = new Set(['midterm', 'final', 'quiz', 'assignment']);
        const normalizedType = type !== undefined && type !== null && String(type).trim() !== ''
            ? String(type).trim().toLowerCase()
            : 'midterm';
        if (!VALID_EXAM_TYPES.has(normalizedType)) {
            return res.status(400).json({ message: 'Invalid exam type; must be midterm, final, quiz, or assignment' });
        }

        const auth = await authorizeTeacherTarget(req, {
            courseId: String(courseId),
            ...(classId ? { classId: String(classId) } : {}),
        });
        if (!auth.ok) {
            return res.status(auth.status).json({ message: auth.message });
        }

        // Enforce class/course cohort relationship consistency when both are specified
        if (classId && auth.classDoc && auth.courseDoc) {
            const { cohortMismatch } = resolveExamCohortIds({
                class: auth.classDoc,
                course: auth.courseDoc,
            });
            if (cohortMismatch) {
                return res.status(400).json({
                    message: 'Selected class has no students enrolled in the chosen course',
                });
            }
        }

        const parsedDate = date ? new Date(date) : null;
        if (!parsedDate || Number.isNaN(parsedDate.getTime())) {
            return res.status(400).json({ message: 'A valid exam date is required' });
        }

        const parsedMaxMarks = Number(maxMarks);
        if (!Number.isFinite(parsedMaxMarks) || parsedMaxMarks <= 0) {
            return res.status(400).json({ message: 'maxMarks must be a positive number' });
        }

        const parsedPassingMarks = passingMarks !== undefined && passingMarks !== null && passingMarks !== ''
            ? Number(passingMarks)
            : Math.ceil(parsedMaxMarks * 0.4);
        if (!Number.isFinite(parsedPassingMarks) || parsedPassingMarks < 0 || parsedPassingMarks > parsedMaxMarks) {
            return res.status(400).json({ message: `passingMarks must be between 0 and ${parsedMaxMarks}` });
        }

        const parsedWeightage = weightage !== undefined && weightage !== null && weightage !== ''
            ? Number(weightage)
            : 100;
        if (!Number.isFinite(parsedWeightage) || parsedWeightage < 0 || parsedWeightage > 100) {
            return res.status(400).json({ message: 'weightage must be a number between 0 and 100' });
        }

        const examPayload: Record<string, unknown> = {
            title: title.trim(),
            course: courseId,
            type: normalizedType,
            date: parsedDate,
            maxMarks: parsedMaxMarks,
            passingMarks: parsedPassingMarks,
            weightage: parsedWeightage,
        };
        if (classId) examPayload.class = classId;
        if (typeof description === 'string' && description.trim()) {
            examPayload.description = description.trim();
        }

        const exam: any = await Exam.create(examPayload);
        const course = auth.courseDoc;

        // Vercel-safe BCC notification for Exam Schedule scoped to exact exam cohort (class ∩ course when both populated)
        try {
            const { eligibleIds } = resolveExamCohortIds({
                class: auth.classDoc,
                course: auth.courseDoc,
            });
            const recipientStudentIds = Array.from(eligibleIds);
            const targetClassName = auth.classDoc?.name;

            if (recipientStudentIds.length > 0) {
                const baseUrl = getRequestBaseUrl(req);
                const parentLinks = await NotificationService.getStudentParentLinks(recipientStudentIds);
                const parentIds = parentLinks.map((p) => p.parentId);

                await Promise.allSettled([
                    NotificationService.sendToMany({
                        recipientIds: recipientStudentIds,
                        type: 'ACADEMIC',
                        title: `Exam Scheduled: ${exam.title}`,
                        content: `An exam "${exam.title}" for ${course?.title || 'Course'} has been scheduled on ${new Date(exam.date).toLocaleDateString()}.`,
                        data: {
                            title: exam.title,
                            course: course?.title,
                            className: targetClassName,
                            examDate: exam.date,
                            maxPoints: exam.maxMarks,
                            baseUrl,
                        },
                        priority: 'urgent',
                        deliveryMode: 'bcc',
                        baseUrl,
                    }),
                    parentIds.length > 0
                        ? NotificationService.sendToMany({
                            recipientIds: parentIds,
                            type: 'ACADEMIC',
                            title: `Child Exam Scheduled: ${exam.title}`,
                            content: `An upcoming exam "${exam.title}" (${course?.title || 'Course'}) has been scheduled for ${new Date(exam.date).toLocaleDateString()}.`,
                            data: {
                                title: exam.title,
                                course: course?.title,
                                className: targetClassName,
                                examDate: exam.date,
                                maxPoints: exam.maxMarks,
                                baseUrl,
                            },
                            priority: 'high',
                            deliveryMode: 'bcc',
                            baseUrl,
                        })
                        : Promise.resolve(),
                ]);
            }
        } catch (err) {
            console.error('[Teacher Controller] Exam notification error:', err);
        }

        res.status(201).json({ message: 'Exam created', exam });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const recordGrade = async (req: any, res: Response) => {
    try {
        const { examId, studentId, obtainedMarks, remarks } = req.body;

        if (!mongoose.Types.ObjectId.isValid(String(examId)) || !mongoose.Types.ObjectId.isValid(String(studentId))) {
            return res.status(400).json({ message: 'Valid examId and studentId are required' });
        }

        const exam: any = await Exam.findById(examId).populate('course').populate('class');
        if (!exam) return res.status(404).json({ message: 'Exam not found' });

        const ownsCourse = String(exam.course?.teacher) === String(req.user.id);
        const ownsClass = !exam.class || String(exam.class?.classTeacher) === String(req.user.id);
        if (req.user.role !== 'admin' && (!ownsCourse || !ownsClass)) {
            return res.status(403).json({ message: 'Unauthorized grading attempt' });
        }

        // Validate numeric mark bounds against exam.maxMarks
        const maxMarks = Number(exam.maxMarks);
        const numericMarks = Number(obtainedMarks);
        if (!Number.isFinite(numericMarks) || numericMarks < 0 || (Number.isFinite(maxMarks) && maxMarks > 0 && numericMarks > maxMarks)) {
            return res.status(400).json({
                message: `Obtained marks must be a valid number between 0 and ${maxMarks || 100}`,
            });
        }

        // Verify student belongs to the exact exam cohort (enforces class ∩ course consistency & fails closed)
        const { eligibleIds } = resolveExamCohortIds(exam);
        if (!eligibleIds.has(String(studentId))) {
            return res.status(403).json({ message: 'Selected student is not enrolled in this exam cohort' });
        }

        const grade = await Grade.findOneAndUpdate(
            { exam: examId, student: studentId },
            { 
                obtainedMarks: numericMarks, 
                feedback: typeof remarks === 'string' ? remarks.trim() : undefined, 
                gradedBy: req.user.id 
            },
            { new: true, upsert: true, runValidators: true }
        );

        // Notify student AND linked parent with full exam grade details
        try {
            const studentDoc = await User.findById(studentId).select('name parent');
            const totalMarks = exam.maxMarks;
            const percentage = totalMarks ? Math.round((numericMarks / Number(totalMarks)) * 100) : undefined;
            const letterGrade = totalMarks ? calculateLetterGrade(numericMarks, Number(totalMarks)) : undefined;
            const baseUrl = getRequestBaseUrl(req);

            const tasks: Promise<unknown>[] = [
                NotificationService.send({
                    recipient: new mongoose.Types.ObjectId(studentId) as any,
                    type: 'ACADEMIC',
                    title: `Exam Result Published: ${exam.title}`,
                    content: `Your grade for "${exam.title}" has been recorded: ${obtainedMarks}${totalMarks ? ` / ${totalMarks}` : ''}.`,
                    data: {
                        template: 'grade',
                        category: 'Exam',
                        title: exam.title,
                        course: exam.course?.title,
                        score: obtainedMarks,
                        maxScore: totalMarks,
                        percentage,
                        grade: letterGrade,
                        feedback: remarks,
                        examId,
                        gradeId: grade._id,
                        isParent: false,
                        baseUrl,
                    },
                    priority: 'high'
                }),
            ];

            if (studentDoc?.parent) {
                tasks.push(
                    NotificationService.send({
                        recipient: studentDoc.parent as any,
                        type: 'ACADEMIC',
                        title: `Child Exam Result: ${studentDoc.name} — ${exam.title}`,
                        content: `${studentDoc.name} scored ${obtainedMarks}${totalMarks ? ` / ${totalMarks}` : ''} in "${exam.title}".`,
                        data: {
                            template: 'grade',
                            category: 'Exam',
                            title: exam.title,
                            course: exam.course?.title,
                            score: obtainedMarks,
                            maxScore: totalMarks,
                            percentage,
                            grade: letterGrade,
                            feedback: remarks,
                            studentName: studentDoc.name,
                            isParent: true,
                            baseUrl,
                        },
                        priority: 'high',
                    })
                );
            }

            await Promise.allSettled(tasks);
        } catch (notifyErr) {
            console.error('[Teacher Controller] recordGrade notification error:', notifyErr);
        }

        res.status(200).json({ message: 'Grade recorded', grade });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getExamsAndGrades = async (req: any, res: Response) => {
    try {
        const teacherId = req.user.id;
        const courses = await Course.find({ teacher: teacherId });
        const courseIds = courses.map(c => c._id);

        const exams = await Exam.find({ course: { $in: courseIds } }).populate('course', 'title').populate('class', 'name');
        const grades = await Grade.find({ exam: { $in: exams.map(e => e._id) } }).populate('student', 'name');
        
        res.status(200).json({ exams, grades });
    } catch (error: any) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getExamStudents = async (req: any, res: Response) => {
    try {
        const { id } = req.params;
        if (!mongoose.Types.ObjectId.isValid(String(id))) {
            return res.status(400).json({ message: 'Invalid exam ID' });
        }

        const exam: any = await Exam.findById(id).populate('course').populate('class');
        if (!exam) return res.status(404).json({ message: 'Exam not found' });

        const ownsCourse = String(exam.course?.teacher) === String(req.user.id);
        const ownsClass = !exam.class || String(exam.class?.classTeacher) === String(req.user.id);
        if (req.user.role !== 'admin' && (!ownsCourse || !ownsClass)) {
            return res.status(403).json({ message: 'Unauthorized' });
        }

        const { eligibleIds: cohortIds } = resolveExamCohortIds(exam);

        const students = cohortIds.size > 0
            ? await User.find({ _id: { $in: Array.from(cohortIds) } }).select('name email')
            : [];
        
        const grades = await Grade.find({ exam: id });

        res.status(200).json({ students, grades, exam });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * TEACHER - NOTICES
 */
export const getTeacherNotices = async (req: any, res: Response) => {
    try {
        const now = new Date();
        const teacherId = req.user.id;
        
        // Find classes this teacher teaches to filter targetClass notices
        const classes = await Class.find({ classTeacher: teacherId }).select('_id');
        const classIds = classes.map(c => c._id);

        const query: any = {
             $or: [
                 { audience: { $in: ['all', 'teachers'] } },
                 { targetClass: { $in: classIds } },
                 { author: teacherId }
             ],
             $and: [
                 { $or: [{ expiryDate: { $exists: false } }, { expiryDate: { $gte: now } }, { expiryDate: null }] }
             ]
        };

        const notices = await Notice.find(query).sort({ isPinned: -1, createdAt: -1 });
        res.status(200).json({ notices });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const createNotice = async (req: any, res: Response) => {
    try {
        const { title, content, audience, targetClass, type, expiryDate, isPinned, sendEmail = true } = req.body;
        
        // Validation: Teacher can only target 'admins' or 'students'
        if (audience.includes('all') || audience.includes('parents') || audience.includes('teachers')) {
            return res.status(403).json({ message: "Teachers cannot broadcast to 'all', 'parents', or 'teachers'." });
        }

        // If targeting students, targetClass must be provided AND owned by this teacher
        if (audience.includes('students')) {
            if (!targetClass) {
                return res.status(400).json({ message: "targetClass is required when audience includes 'students'." });
            }
            const classAuth = await authorizeTeacherTarget(req, { classId: String(targetClass) });
            if (!classAuth.ok) {
                return res.status(classAuth.status).json({ message: classAuth.message });
            }
        }

        const notice = await Notice.create({
            title,
            content,
            author: req.user.id,
            audience: audience || ['students'],
            targetClass,
            type: type || 'academic',
            expiryDate,
            isPinned: isPinned || false
        });

        // Persist DB notifications, emit to targeted recipients' socket rooms & send BCC email (no cross-role leak)
        try {
            const teacherUser = await User.findById(req.user.id).select('name');
            const recipientIds = new Set<string>();

            if (notice.audience.includes('students') && targetClass) {
                const target = await resolveTargetStudents({ classId: targetClass });
                target.studentIds.forEach((sid) => recipientIds.add(sid));
            }
            if (notice.audience.includes('admins')) {
                const admins = await User.find({ role: 'admin', status: { $ne: 'suspended' } }).select('_id');
                admins.forEach((a) => recipientIds.add(String(a._id)));
            }
            recipientIds.delete(String(req.user.id));

            if (recipientIds.size > 0) {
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
                        category: notice.type || 'academic',
                        priority: notice.isPinned ? 'high' : 'medium',
                        authorName: teacherUser?.name || 'Teacher',
                        noticeId: notice._id,
                        baseUrl,
                    },
                    priority: notice.isPinned ? 'high' : 'medium',
                    deliveryMode: 'bcc',
                    skipEmail: sendEmail === false,
                    baseUrl,
                });
            }
        } catch (notifyErr) {
            console.error('[Teacher Controller] Notice email delivery error:', notifyErr);
        }

        res.status(201).json({ message: 'Notice created successfully', notice });
    } catch (error) {
        console.error(chalk.red('[Teacher Controller] createNotice error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const deleteNotice = async (req: any, res: Response) => {
    try {
        const { id } = req.params;
        const notice = await Notice.findById(id);

        if (!notice) return res.status(404).json({ message: 'Notice not found' });
        if (String(notice.author) !== req.user.id) return res.status(403).json({ message: 'Unauthorized: You can only delete your own notices' });

        await Notice.findByIdAndDelete(id);
        res.status(200).json({ message: 'Notice deleted successfully' });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * TEACHER - MESSAGING
 */
export const getTeacherChatHistory = async (req: any, res: Response) => {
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

export const getTeacherConversations = async (req: any, res: Response) => {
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

export const sendTeacherMessage = async (req: any, res: Response) => {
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
                    senderName: senderUser?.name || 'Teacher',
                    recipientId: String(receiver),
                    content: String(content),
                    baseUrl: getRequestBaseUrl(req),
                });
            }
        } catch (notifyErr) {
            console.error('[Teacher Controller] sendTeacherMessage notification error:', notifyErr);
        }

        res.status(201).json({ message: 'Message sent successfully', newMessage });
    } catch (error) {
        console.error(chalk.red('[Teacher Controller] sendTeacherMessage error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};
