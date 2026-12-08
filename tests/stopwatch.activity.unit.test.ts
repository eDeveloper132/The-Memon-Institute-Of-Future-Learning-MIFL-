import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import mongoose from 'mongoose';
import fs from 'fs';
import path from 'path';

/**
 * Strictly isolated unit tests for Teacher Stopwatch Activity Times CRUD,
 * Course Roster Loading (0 / 1 / multiple batches), and stopwatch.html safety invariants.
 * NEVER imports connectDB or touches the live MongoDB database.
 */

const mockActivityCreate = jest.fn<any>();
const mockActivityFind = jest.fn<any>();
const mockActivityFindOneAndUpdate = jest.fn<any>();
const mockActivityFindOneAndDelete = jest.fn<any>();
const mockClassFindById = jest.fn<any>();
const mockCourseFindById = jest.fn<any>();
const mockUserFind = jest.fn<any>();
const mockAttendanceFind = jest.fn<any>();

jest.unstable_mockModule('../schemas/models/activityTime.model.js', () => ({
    ActivityTime: {
        create: mockActivityCreate,
        find: mockActivityFind,
        findOneAndUpdate: mockActivityFindOneAndUpdate,
        findOneAndDelete: mockActivityFindOneAndDelete,
    },
}));

jest.unstable_mockModule('../schemas/models/class.model.js', () => ({
    Class: {
        findById: mockClassFindById,
    },
}));

jest.unstable_mockModule('../schemas/models/course.model.js', () => ({
    Course: {
        findById: mockCourseFindById,
    },
}));

jest.unstable_mockModule('../schemas/models/user.model.js', () => ({
    User: {
        find: mockUserFind,
        findById: jest.fn<any>(),
    },
}));

jest.unstable_mockModule('../schemas/models/attendance.model.js', () => ({
    Attendance: {
        find: mockAttendanceFind,
    },
}));

jest.unstable_mockModule('../services/notification.service.js', () => ({
    NotificationService: {
        send: jest.fn<any>().mockResolvedValue({ notified: true, emailed: false }),
        sendToMany: jest.fn<any>().mockResolvedValue({ notifiedCount: 0, emailedCount: 0 }),
        notifyAdmins: jest.fn<any>().mockResolvedValue(undefined),
        broadcast: jest.fn<any>().mockResolvedValue(undefined),
    },
}));

jest.unstable_mockModule('../services/mail.service.js', () => ({
    sendMail: jest.fn<any>().mockResolvedValue(true),
    getPortalBaseUrl: jest.fn<any>(() => 'https://mifl.edu.pk'),
}));

const {
    saveActivityTime,
    getActivityTimes,
    updateActivityTime,
    deleteActivityTime,
    getAttendanceData,
} = await import('../controllers/teacher.controller.js');

function makeChain(value: any) {
    const chain: any = {
        select: jest.fn<any>(() => chain),
        populate: jest.fn<any>(() => chain),
        sort: jest.fn<any>(() => chain),
        limit: jest.fn<any>(() => chain),
        lean: jest.fn<any>(() => Promise.resolve(value)),
        then: (resolve: any, reject?: any) => Promise.resolve(value).then(resolve, reject),
    };
    return chain;
}

function makeRes() {
    const res: any = {
        statusCode: 200,
        body: null,
        status(code: number) {
            this.statusCode = code;
            return this;
        },
        json(payload: any) {
            this.body = payload;
            return this;
        },
    };
    return res;
}

describe('Stopwatch Activity Time CRUD & Safety (PHR 231)', () => {
    const teacherId = new mongoose.Types.ObjectId().toString();
    const otherTeacherId = new mongoose.Types.ObjectId().toString();
    const studentId = new mongoose.Types.ObjectId().toString();
    const student2Id = new mongoose.Types.ObjectId().toString();
    const outsiderStudentId = new mongoose.Types.ObjectId().toString();
    const classId = new mongoose.Types.ObjectId().toString();
    const courseId = new mongoose.Types.ObjectId().toString();
    const activityId = new mongoose.Types.ObjectId().toString();

    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('saveActivityTime validates targetType, name, duration, teacher ownership, and student roster', async () => {
        // 1. Invalid targetType -> 400
        const resBadType = makeRes();
        await saveActivityTime({
            user: { id: teacherId, role: 'teacher' },
            body: { studentId, targetType: 'invalid', targetId: classId, activityName: 'Reading', duration: '00:00:10', durationMs: 10000 },
        }, resBadType);
        expect(resBadType.statusCode).toBe(400);

        // 2. Whitespace activityName -> 400
        const resBlankName = makeRes();
        await saveActivityTime({
            user: { id: teacherId, role: 'teacher' },
            body: { studentId, targetType: 'class', targetId: classId, activityName: '   ', duration: '00:00:10', durationMs: 10000 },
        }, resBlankName);
        expect(resBlankName.statusCode).toBe(400);

        // 3. Zero or >24h durationMs -> 400
        const resZeroMs = makeRes();
        await saveActivityTime({
            user: { id: teacherId, role: 'teacher' },
            body: { studentId, targetType: 'class', targetId: classId, activityName: 'Reading', duration: '00:00:00', durationMs: 0 },
        }, resZeroMs);
        expect(resZeroMs.statusCode).toBe(400);

        const resTooLong = makeRes();
        await saveActivityTime({
            user: { id: teacherId, role: 'teacher' },
            body: { studentId, targetType: 'class', targetId: classId, activityName: 'Reading', durationMs: 25 * 60 * 60 * 1000 },
        }, resTooLong);
        expect(resTooLong.statusCode).toBe(400);

        // 4. Malformed duration string -> 400
        const resBadDuration = makeRes();
        await saveActivityTime({
            user: { id: teacherId, role: 'teacher' },
            body: { studentId, targetType: 'class', targetId: classId, activityName: 'Reading', duration: '00:99:10', durationMs: 10000 },
        }, resBadDuration);
        expect(resBadDuration.statusCode).toBe(400);

        // 5. Unauthorized teacher for course -> 403
        mockCourseFindById.mockReturnValueOnce(makeChain({
            _id: courseId,
            title: 'Web Dev',
            teacher: otherTeacherId,
            enrolledStudents: [studentId],
            batches: [],
        }));
        const resWrongTeacher = makeRes();
        await saveActivityTime({
            user: { id: teacherId, role: 'teacher' },
            body: { studentId, targetType: 'course', targetId: courseId, activityName: 'Reading', duration: '00:00:10', durationMs: 10000 },
        }, resWrongTeacher);
        expect(resWrongTeacher.statusCode).toBe(403);

        // 6. Student not in roster -> 403
        mockCourseFindById.mockReturnValueOnce(makeChain({
            _id: courseId,
            title: 'Web Dev',
            teacher: teacherId,
            enrolledStudents: [studentId],
            batches: [],
        }));
        const resOutsider = makeRes();
        await saveActivityTime({
            user: { id: teacherId, role: 'teacher' },
            body: { studentId: outsiderStudentId, targetType: 'course', targetId: courseId, activityName: 'Reading', duration: '00:00:10', durationMs: 10000 },
        }, resOutsider);
        expect(resOutsider.statusCode).toBe(403);

        // 7. Valid sub-second course activity (500ms, 00:00:00) on a course with 0 batches -> 201
        mockCourseFindById.mockReturnValueOnce(makeChain({
            _id: courseId,
            title: 'Web Dev',
            teacher: teacherId,
            enrolledStudents: [studentId],
            batches: [],
        }));
        const createdDoc = {
            _id: activityId,
            student: { _id: studentId, name: 'Ali' },
            teacher: teacherId,
            targetType: 'course',
            targetId: courseId,
            activityName: 'Quick Drill',
            duration: '00:00:00',
            durationMs: 500,
            populate: jest.fn<any>().mockResolvedValue(undefined),
            toObject() {
                return {
                    _id: this._id,
                    student: this.student,
                    teacher: this.teacher,
                    targetType: this.targetType,
                    targetId: this.targetId,
                    activityName: this.activityName,
                    duration: this.duration,
                    durationMs: this.durationMs,
                };
            },
        };
        mockActivityCreate.mockResolvedValueOnce(createdDoc);

        const resOk = makeRes();
        await saveActivityTime({
            user: { id: teacherId, role: 'teacher' },
            body: { studentId, targetType: 'course', targetId: courseId, activityName: '  Quick Drill  ', duration: '00:00:00', durationMs: 500 },
        }, resOk);
        expect(resOk.statusCode).toBe(201);
        expect(mockActivityCreate).toHaveBeenCalledWith(expect.objectContaining({
            activityName: 'Quick Drill',
            duration: '00:00:00',
            durationMs: 500,
        }));
        expect(resOk.body.activityTime.targetName).toBe('Web Dev');
    });

    it('getActivityTimes returns teacher-scoped logs with resolved class and course target names', async () => {
        const classAct = {
            _id: activityId,
            targetType: 'class',
            targetId: classId,
            activityName: 'Reading',
            duration: '00:01:05',
            durationMs: 65000,
            toObject() { return { _id: this._id, targetType: this.targetType, targetId: this.targetId, activityName: this.activityName, duration: this.duration, durationMs: this.durationMs }; },
        };
        const courseAct = {
            _id: new mongoose.Types.ObjectId().toString(),
            targetType: 'course',
            targetId: courseId,
            activityName: 'Presentation',
            duration: '00:03:00',
            durationMs: 180000,
            toObject() { return { _id: this._id, targetType: this.targetType, targetId: this.targetId, activityName: this.activityName, duration: this.duration, durationMs: this.durationMs }; },
        };
        mockActivityFind.mockReturnValueOnce(makeChain([classAct, courseAct]));
        mockClassFindById.mockReturnValueOnce(makeChain({ name: 'Grade 8-A' }));
        mockCourseFindById.mockReturnValueOnce(makeChain({ title: 'Python Basics' }));

        const res = makeRes();
        await getActivityTimes({ user: { id: teacherId, role: 'teacher' } }, res);
        expect(res.statusCode).toBe(200);
        expect(res.body.activities).toHaveLength(2);
        expect(res.body.activities[0].targetName).toBe('Grade 8-A');
        expect(res.body.activities[1].targetName).toBe('Python Basics');
    });

    it('updateActivityTime enforces ObjectId, name, duration format, durationMs bounds, and runValidators', async () => {
        // 1. Invalid ID -> 400
        const resBadId = makeRes();
        await updateActivityTime({
            params: { id: 'not-an-object-id' },
            user: { id: teacherId, role: 'teacher' },
            body: { activityName: 'Updated', duration: '00:01:00', durationMs: 60000 },
        }, resBadId);
        expect(resBadId.statusCode).toBe(400);

        // 2. Blank activityName -> 400
        const resBlank = makeRes();
        await updateActivityTime({
            params: { id: activityId },
            user: { id: teacherId, role: 'teacher' },
            body: { activityName: '   ', duration: '00:01:00', durationMs: 60000 },
        }, resBlank);
        expect(resBlank.statusCode).toBe(400);

        // 3. Negative / zero / >24h durationMs -> 400
        const resNeg = makeRes();
        await updateActivityTime({
            params: { id: activityId },
            user: { id: teacherId, role: 'teacher' },
            body: { activityName: 'Updated', duration: '00:01:00', durationMs: -100 },
        }, resNeg);
        expect(resNeg.statusCode).toBe(400);

        const resZero = makeRes();
        await updateActivityTime({
            params: { id: activityId },
            user: { id: teacherId, role: 'teacher' },
            body: { activityName: 'Updated', duration: '00:00:00', durationMs: 0 },
        }, resZero);
        expect(resZero.statusCode).toBe(400);

        // 4. Invalid HH:MM:SS string (minutes > 59) -> 400
        const resBadFmt = makeRes();
        await updateActivityTime({
            params: { id: activityId },
            user: { id: teacherId, role: 'teacher' },
            body: { activityName: 'Updated', duration: '00:99:00', durationMs: 5940000 },
        }, resBadFmt);
        expect(resBadFmt.statusCode).toBe(400);

        // 5. Mismatched duration string vs durationMs -> 400
        const resMismatch = makeRes();
        await updateActivityTime({
            params: { id: activityId },
            user: { id: teacherId, role: 'teacher' },
            body: { activityName: 'Updated', duration: '00:01:00', durationMs: 120000 },
        }, resMismatch);
        expect(resMismatch.statusCode).toBe(400);
        expect(mockActivityFindOneAndUpdate).not.toHaveBeenCalled();

        // 6. Unauthorized / missing record -> 404
        mockActivityFindOneAndUpdate.mockReturnValueOnce(makeChain(null));
        const resNotFound = makeRes();
        await updateActivityTime({
            params: { id: activityId },
            user: { id: teacherId, role: 'teacher' },
            body: { activityName: 'Updated', duration: '00:02:00', durationMs: 120000 },
        }, resNotFound);
        expect(resNotFound.statusCode).toBe(404);

        // 7. Valid update -> 200 with runValidators: true and trimmed activityName
        mockActivityFindOneAndUpdate.mockReturnValueOnce(makeChain({
            _id: activityId,
            targetType: 'course',
            targetId: courseId,
            activityName: 'Oral Exam',
            duration: '00:02:30',
            durationMs: 150000,
            toObject() {
                return {
                    _id: this._id,
                    targetType: this.targetType,
                    targetId: this.targetId,
                    activityName: this.activityName,
                    duration: this.duration,
                    durationMs: this.durationMs,
                };
            },
        }));
        mockCourseFindById.mockReturnValueOnce(makeChain({ title: 'Web Dev' }));

        const resValid = makeRes();
        await updateActivityTime({
            params: { id: activityId },
            user: { id: teacherId, role: 'teacher' },
            body: { activityName: '  Oral Exam  ', duration: '00:02:30', durationMs: 150000 },
        }, resValid);
        expect(resValid.statusCode).toBe(200);
        expect(mockActivityFindOneAndUpdate).toHaveBeenLastCalledWith(
            { _id: activityId, teacher: teacherId },
            { activityName: 'Oral Exam', duration: '00:02:30', durationMs: 150000 },
            { new: true, runValidators: true }
        );
        expect(resValid.body.activityTime.targetName).toBe('Web Dev');
    });

    it('deleteActivityTime validates ObjectId, enforces teacher ownership, and deletes owned record', async () => {
        const resBadId = makeRes();
        await deleteActivityTime({ params: { id: 'bad-id' }, user: { id: teacherId, role: 'teacher' } }, resBadId);
        expect(resBadId.statusCode).toBe(400);
        expect(mockActivityFindOneAndDelete).not.toHaveBeenCalled();

        mockActivityFindOneAndDelete.mockResolvedValueOnce(null);
        const res404 = makeRes();
        await deleteActivityTime({ params: { id: activityId }, user: { id: teacherId, role: 'teacher' } }, res404);
        expect(res404.statusCode).toBe(404);

        mockActivityFindOneAndDelete.mockResolvedValueOnce({ _id: activityId });
        const res200 = makeRes();
        await deleteActivityTime({ params: { id: activityId }, user: { id: teacherId, role: 'teacher' } }, res200);
        expect(res200.statusCode).toBe(200);
        expect(mockActivityFindOneAndDelete).toHaveBeenLastCalledWith({ _id: activityId, teacher: teacherId });
    });

    it('getAttendanceData without batchId returns full course roster for 0 batches and multi-batch courses', async () => {
        // Case A: Course with 0 batches and direct enrolledStudents
        mockCourseFindById.mockReturnValueOnce(makeChain({
            _id: courseId,
            title: 'No-Batch Course',
            teacher: teacherId,
            enrolledStudents: [studentId],
            batches: [],
        }));
        mockUserFind.mockReturnValueOnce(makeChain([{ _id: studentId, name: 'Ayesha', email: 'a@test.com' }]));
        mockAttendanceFind.mockResolvedValueOnce([]);

        const resNoBatch = makeRes();
        await getAttendanceData({
            user: { id: teacherId, role: 'teacher' },
            query: { courseId },
        }, resNoBatch);
        expect(resNoBatch.statusCode).toBe(200);
        expect(resNoBatch.body.students).toHaveLength(1);

        // Case B: Course with 2 batches returns students across ALL batches
        mockCourseFindById.mockReturnValueOnce(makeChain({
            _id: courseId,
            title: 'Multi-Batch Course',
            teacher: teacherId,
            enrolledStudents: [],
            batches: [
                { _id: new mongoose.Types.ObjectId(), name: 'Batch 1', students: [studentId] },
                { _id: new mongoose.Types.ObjectId(), name: 'Batch 2', students: [student2Id] },
            ],
        }));
        mockUserFind.mockReturnValueOnce(makeChain([
            { _id: studentId, name: 'Ayesha', email: 'a@test.com' },
            { _id: student2Id, name: 'Bilal', email: 'b@test.com' },
        ]));
        mockAttendanceFind.mockResolvedValueOnce([]);

        const resMulti = makeRes();
        await getAttendanceData({
            user: { id: teacherId, role: 'teacher' },
            query: { courseId },
        }, resMulti);
        expect(resMulti.statusCode).toBe(200);
        expect(resMulti.body.students).toHaveLength(2);
    });

    it('stopwatch.html omits batchId restriction, snapshots elapsed time on pause/save, and escapes rendered values', () => {
        const html = fs.readFileSync(
            path.resolve(process.cwd(), 'public/protected/teacher/stopwatch.html'),
            'utf8'
        );

        // Course roster request must not hardcode batches[0]
        expect(html).not.toContain('batches[0]');
        expect(html).toContain('courseId=${encodeURIComponent(targetId)}');

        // Elapsed time snapshotted on pause and save
        expect(html).toContain('function snapshotElapsed()');
        expect(html).toContain('const capturedMs = snapshotElapsed();');

        // Dynamic activity fields escaped before innerHTML interpolation
        expect(html).toContain('escapeHtml(act.activityName)');
        expect(html).toContain("escapeHtml(act.student?.name || 'Unknown Student')");
        expect(html).toContain("escapeHtml(act.targetName || '')");
        expect(html).toContain('escapeHtml(act.duration)');
        expect(html).toContain('escapeHtml(act._id)');

        // Failed activity history requests replace the loading skeleton and notify the teacher
        expect(html).toContain("if (!res.ok) throw new Error('Failed to load recent activity logs')");
        expect(html).toContain('Activity logs could not be loaded. Refresh to try again.');
    });
});
