import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import mongoose from 'mongoose';

/**
 * Strictly isolated unit tests for Student Portal Course Batch Selection.
 * NEVER imports connectDB or touches the live MongoDB database.
 */

const mockUserFindById = jest.fn<any>();
const mockClassFind = jest.fn<any>();
const mockClassFindById = jest.fn<any>();
const mockClassFindOne = jest.fn<any>();
const mockCourseFind = jest.fn<any>();
const mockCourseFindById = jest.fn<any>();
const mockCourseFindOneAndUpdate = jest.fn<any>();
const mockCourseFindByIdAndUpdate = jest.fn<any>();
const mockEnrollmentFind = jest.fn<any>();
const mockEnrollmentFindById = jest.fn<any>();
const mockEnrollmentFindOneAndUpdate = jest.fn<any>();
const mockEnrollmentFindByIdAndUpdate = jest.fn<any>();
const mockAttendanceBulkWrite = jest.fn<any>();
const mockUserFind = jest.fn<any>();

const mockNotifySend = jest.fn<any>().mockResolvedValue({ notified: true, emailed: false });
const mockNotifyAdmins = jest.fn<any>().mockResolvedValue(undefined);
const mockSendMail = jest.fn<any>().mockResolvedValue(true);

jest.unstable_mockModule('../schemas/models/user.model.js', () => ({
    User: {
        findById: mockUserFindById,
        find: mockUserFind,
        findOneAndUpdate: jest.fn<any>(),
        updateMany: jest.fn<any>(),
    },
}));

jest.unstable_mockModule('../schemas/models/class.model.js', () => ({
    Class: {
        find: mockClassFind,
        findById: mockClassFindById,
        findOne: mockClassFindOne,
        findOneAndUpdate: jest.fn<any>(),
        findByIdAndUpdate: jest.fn<any>(),
        updateMany: jest.fn<any>(),
        exists: jest.fn<any>(),
    },
}));

jest.unstable_mockModule('../schemas/models/course.model.js', () => ({
    Course: {
        find: mockCourseFind,
        findById: mockCourseFindById,
        findOneAndUpdate: mockCourseFindOneAndUpdate,
        findByIdAndUpdate: mockCourseFindByIdAndUpdate,
        updateMany: jest.fn<any>(),
        exists: jest.fn<any>(),
    },
}));

jest.unstable_mockModule('../schemas/models/enrollmentRequest.model.js', () => ({
    EnrollmentRequest: {
        find: mockEnrollmentFind,
        findById: mockEnrollmentFindById,
        findOneAndUpdate: mockEnrollmentFindOneAndUpdate,
        findByIdAndUpdate: mockEnrollmentFindByIdAndUpdate,
        updateMany: jest.fn<any>(),
        exists: jest.fn<any>(),
    },
}));

jest.unstable_mockModule('../schemas/models/attendance.model.js', () => ({
    Attendance: {
        find: jest.fn<any>(),
        bulkWrite: mockAttendanceBulkWrite,
        findOneAndUpdate: jest.fn<any>(),
        exists: jest.fn<any>(),
    },
}));

jest.unstable_mockModule('../services/notification.service.js', () => ({
    NotificationService: {
        send: mockNotifySend,
        sendToMany: jest.fn<any>().mockResolvedValue({ notifiedCount: 0, emailedCount: 0 }),
        notifyAdmins: mockNotifyAdmins,
        broadcast: jest.fn<any>().mockResolvedValue(undefined),
    },
}));

jest.unstable_mockModule('../services/mail.service.js', () => ({
    mailService: { sendMail: mockSendMail },
    getPortalBaseUrl: () => 'https://mifl.example.com',
}));

jest.unstable_mockModule('../services/emailTemplates.js', () => ({
    emailTemplates: {
        enrollmentUpdate: () => '<p>enrollment</p>',
    },
}));

const { getAvailableOpportunities, applyForEnrollment } = await import('../controllers/enrollment.controller.js');
const { processEnrollmentRequest } = await import('../controllers/admin.controller.js');
const { getMyRoadmaps } = await import('../controllers/student.controller.js');
const { markAttendance } = await import('../controllers/teacher.controller.js');
const {
    parseCourseScheduleDates,
    evaluateCourseSchedule,
    isAttendanceDateAllowedForCourse,
} = await import('../services/courseSchedule.service.js');

function makeRes() {
    const res: any = {
        statusCode: 200,
        body: undefined,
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

function makeChain(result: any) {
    const chain: any = {
        select: jest.fn<any>(() => chain),
        populate: jest.fn<any>(() => chain),
        sort: jest.fn<any>(() => chain),
        limit: jest.fn<any>(() => chain),
        session: jest.fn<any>(() => chain),
        then: (resolve: any, reject: any) => Promise.resolve(result).then(resolve, reject),
    };
    return chain;
}

describe('Student Portal Course Batch Selection (Isolated Mocked Unit Tests)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('exposes availableBatches, enrolledBatchName, and requestedBatchName in getAvailableOpportunities', async () => {
        const studentId = new mongoose.Types.ObjectId().toString();
        const course1Id = new mongoose.Types.ObjectId();
        const course2Id = new mongoose.Types.ObjectId();
        const bMorningId = new mongoose.Types.ObjectId();
        const bEveningId = new mongoose.Types.ObjectId();
        const reqId = new mongoose.Types.ObjectId();

        mockUserFindById.mockReturnValue(makeChain({ _id: studentId, currentClass: null }));
        mockClassFind.mockReturnValue(makeChain([]));
        mockCourseFind.mockReturnValue(makeChain([
            {
                _id: course1Id,
                title: 'Web Development',
                code: 'WEB101',
                enrollmentFee: 5000,
                enrolledStudents: [],
                batches: [
                    { _id: bMorningId, name: 'Morning Batch', students: [new mongoose.Types.ObjectId()] },
                    { _id: bEveningId, name: 'Evening Batch', students: [] },
                ],
                toObject() {
                    return { _id: this._id, title: this.title, code: this.code, enrollmentFee: this.enrollmentFee };
                },
            },
            {
                _id: course2Id,
                title: 'AI Fundamentals',
                code: 'AI201',
                enrollmentFee: 7000,
                enrolledStudents: [studentId],
                batches: [
                    { _id: bEveningId, name: 'Weekend Batch', students: [studentId] },
                ],
                toObject() {
                    return { _id: this._id, title: this.title, code: this.code, enrollmentFee: this.enrollmentFee };
                },
            },
        ]));
        mockEnrollmentFind.mockReturnValue(makeChain([
            {
                _id: reqId,
                targetType: 'Course',
                targetId: course1Id,
                batchId: bMorningId,
                batchName: 'Morning Batch',
                status: 'pending',
            },
        ]));

        const res = makeRes();
        await getAvailableOpportunities({ user: { id: studentId } } as any, res);

        expect(res.statusCode).toBe(200);
        expect(res.body.courses).toHaveLength(2);
        expect(res.body.courses[0]).toMatchObject({
            enrollmentStatus: 'pending',
            requestedBatchId: String(bMorningId),
            requestedBatchName: 'Morning Batch',
            availableBatches: [
                { _id: String(bMorningId), name: 'Morning Batch', enrolledCount: 1, isEnrolled: false },
                { _id: String(bEveningId), name: 'Evening Batch', enrolledCount: 0, isEnrolled: false },
            ],
        });
        expect(res.body.courses[1]).toMatchObject({
            enrollmentStatus: 'enrolled',
            enrolledBatchId: String(bEveningId),
            enrolledBatchName: 'Weekend Batch',
        });
    });

    it('validates course batchId in applyForEnrollment and persists batchId + batchName on EnrollmentRequest', async () => {
        const studentId = new mongoose.Types.ObjectId().toString();
        const courseId = new mongoose.Types.ObjectId().toString();
        const validBatchId = new mongoose.Types.ObjectId();
        const foreignBatchId = new mongoose.Types.ObjectId().toString();

        mockUserFindById.mockReturnValue(makeChain({
            _id: studentId,
            name: 'Aisha',
            email: 'aisha@example.com',
            role: 'student',
            notificationPrefs: { email: true },
        }));
        mockCourseFindById.mockReturnValue(makeChain({
            _id: courseId,
            title: 'Web Development',
            enrollmentFee: 5000,
            enrolledStudents: [],
            batches: [{ _id: validBatchId, name: 'Morning Batch', students: [] }],
        }));

        // 1. Reject batchId on Class target -> 400
        const resClassBatch = makeRes();
        await applyForEnrollment({
            user: { id: studentId },
            body: { targetType: 'Class', targetId: courseId, batchId: String(validBatchId) },
        } as any, resClassBatch);
        expect(resClassBatch.statusCode).toBe(400);

        // 2. Reject foreign batchId not in course -> 400
        const resForeign = makeRes();
        await applyForEnrollment({
            user: { id: studentId },
            body: { targetType: 'Course', targetId: courseId, batchId: foreignBatchId },
        } as any, resForeign);
        expect(resForeign.statusCode).toBe(400);
        expect(mockEnrollmentFindOneAndUpdate).not.toHaveBeenCalled();

        // 2b. Reject course-only application without batchId -> 400
        const resNoBatch = makeRes();
        await applyForEnrollment({
            user: { id: studentId },
            body: { targetType: 'Course', targetId: courseId },
        } as any, resNoBatch);
        expect(resNoBatch.statusCode).toBe(400);
        expect(mockEnrollmentFindOneAndUpdate).not.toHaveBeenCalled();

        // 2c. Reject application to a course with 0 batches -> 400
        mockCourseFindById.mockReturnValueOnce(makeChain({
            _id: courseId,
            title: 'Empty Batch Course',
            enrollmentFee: 3000,
            enrolledStudents: [],
            batches: [],
        }));
        const resEmptyBatches = makeRes();
        await applyForEnrollment({
            user: { id: studentId },
            body: { targetType: 'Course', targetId: courseId, batchId: String(validBatchId) },
        } as any, resEmptyBatches);
        expect(resEmptyBatches.statusCode).toBe(400);
        expect(mockEnrollmentFindOneAndUpdate).not.toHaveBeenCalled();

        // 3. Accept valid batchId -> persists batchId + batchName and notifies admins with batch label
        mockEnrollmentFindOneAndUpdate.mockResolvedValue({
            value: {
                _id: new mongoose.Types.ObjectId(),
                student: studentId,
                targetType: 'Course',
                targetId: courseId,
                batchId: validBatchId,
                batchName: 'Morning Batch',
                status: 'pending',
            },
            lastErrorObject: { updatedExisting: false },
        });

        const resValid = makeRes();
        await applyForEnrollment({
            user: { id: studentId },
            body: { targetType: 'Course', targetId: courseId, batchId: String(validBatchId) },
            headers: {},
            protocol: 'https',
            get: () => 'mifl.example.com',
        } as any, resValid);

        expect(resValid.statusCode).toBe(201);
        expect(mockEnrollmentFindOneAndUpdate).toHaveBeenCalledWith(
            { student: studentId, targetType: 'Course', targetId: courseId, status: 'pending' },
            {
                $setOnInsert: expect.objectContaining({
                    batchId: validBatchId,
                    batchName: 'Morning Batch',
                }),
            },
            expect.objectContaining({ upsert: true, includeResultMetadata: true })
        );
        expect(mockNotifyAdmins).toHaveBeenCalledWith(
            expect.objectContaining({
                title: 'New Enrollment Request: Web Development (Batch: Morning Batch)',
            })
        );
    });

    it('enrolls student into BOTH enrolledStudents and selected course batch on admin approval, and rejects missing batch with 409', async () => {
        const adminId = new mongoose.Types.ObjectId().toString();
        const studentId = new mongoose.Types.ObjectId();
        const courseId = new mongoose.Types.ObjectId();
        const batchId = new mongoose.Types.ObjectId();
        const missingBatchId = new mongoose.Types.ObjectId();
        const requestId = new mongoose.Types.ObjectId().toString();

        // 1. Requested batch was deleted -> 409 Conflict
        mockEnrollmentFindById.mockReturnValue(makeChain({
            _id: requestId,
            student: studentId,
            targetType: 'Course',
            targetId: courseId,
            batchId: missingBatchId,
            batchName: 'Deleted Batch',
            status: 'pending',
        }));
        mockCourseFindById.mockReturnValue(makeChain({
            _id: courseId,
            title: 'Web Development',
            batches: [{ _id: batchId, name: 'Morning Batch', students: [] }],
        }));

        const resMissing = makeRes();
        await processEnrollmentRequest({
            params: { id: requestId },
            body: { status: 'approved' },
            user: { id: adminId },
        } as any, resMissing);
        expect(resMissing.statusCode).toBe(409);
        expect(mockCourseFindOneAndUpdate).not.toHaveBeenCalled();

        // 1b. Course-only approval without any batchId -> 400 (not allowed)
        jest.clearAllMocks();
        mockEnrollmentFindById.mockReturnValue(makeChain({
            _id: requestId,
            student: studentId,
            targetType: 'Course',
            targetId: courseId,
            status: 'pending',
        }));
        const resNoBatchApprove = makeRes();
        await processEnrollmentRequest({
            params: { id: requestId },
            body: { status: 'approved' },
            user: { id: adminId },
        } as any, resNoBatchApprove);
        expect(resNoBatchApprove.statusCode).toBe(400);
        expect(mockCourseFindOneAndUpdate).not.toHaveBeenCalled();
        expect(mockCourseFindByIdAndUpdate).not.toHaveBeenCalled();

        // 2. Valid batch -> atomically adds student to enrolledStudents and batches.$[b].students
        jest.clearAllMocks();
        mockEnrollmentFindById.mockReturnValue(makeChain({
            _id: requestId,
            student: studentId,
            targetType: 'Course',
            targetId: courseId,
            batchId,
            batchName: 'Morning Batch',
            status: 'pending',
        }));
        mockCourseFindById.mockReturnValue(makeChain({
            _id: courseId,
            title: 'Web Development',
            teacher: new mongoose.Types.ObjectId(),
            batches: [{ _id: batchId, name: 'Morning Batch', students: [] }],
        }));
        mockEnrollmentFindOneAndUpdate.mockReturnValue(makeChain({
            _id: requestId,
            student: studentId,
            targetType: 'Course',
            targetId: courseId,
            batchId,
            batchName: 'Morning Batch',
            status: 'approved',
        }));
        mockCourseFindOneAndUpdate.mockReturnValue(makeChain({
            _id: courseId,
            title: 'Web Development',
            enrolledStudents: [studentId],
            batches: [{ _id: batchId, name: 'Morning Batch', students: [studentId] }],
        }));
        mockUserFindById.mockReturnValue(makeChain({ _id: studentId, name: 'Aisha', parent: null }));

        const resApproved = makeRes();
        await processEnrollmentRequest({
            params: { id: requestId },
            body: { status: 'approved' },
            user: { id: adminId },
            headers: {},
            protocol: 'https',
            get: () => 'mifl.example.com',
        } as any, resApproved);

        expect(resApproved.statusCode).toBe(200);
        expect(mockCourseFindOneAndUpdate).toHaveBeenCalledWith(
            { _id: courseId, 'batches._id': batchId },
            {
                $addToSet: {
                    enrolledStudents: studentId,
                    'batches.$[b].students': studentId,
                },
            },
            {
                arrayFilters: [{ 'b._id': batchId }],
                new: true,
            }
        );
        expect(mockNotifySend).toHaveBeenCalledWith(
            expect.objectContaining({
                title: 'Enrollment Request Approved: Web Development (Batch: Morning Batch)',
            })
        );
    });

    it('returns teacher-published course and class curriculum with enrolledBatchName and strips peer batch rosters in getMyRoadmaps', async () => {
        const studentId = new mongoose.Types.ObjectId().toString();
        const peerStudentId = new mongoose.Types.ObjectId();
        const courseId = new mongoose.Types.ObjectId();
        const classId = new mongoose.Types.ObjectId();

        mockUserFindById.mockReturnValue(makeChain({ _id: studentId, currentClass: null }));
        mockCourseFind.mockReturnValue(makeChain([
            {
                _id: courseId,
                title: 'Full Stack Development',
                code: 'FS101',
                outline: 'Build end-to-end web apps.',
                teacher: { _id: new mongoose.Types.ObjectId(), name: 'Sir Kamran' },
                batches: [
                    { _id: new mongoose.Types.ObjectId(), name: 'Evening Batch', students: [studentId, peerStudentId] },
                ],
                curriculumSections: [
                    {
                        title: 'Frontend Foundations',
                        order: 0,
                        modules: [
                            { title: 'HTML & CSS', description: 'Semantic markup', duration: '1 Week', order: 0 },
                        ],
                    },
                ],
                toObject() {
                    return {
                        _id: this._id,
                        title: this.title,
                        code: this.code,
                        outline: this.outline,
                        teacher: this.teacher,
                        batches: this.batches,
                        curriculumSections: this.curriculumSections,
                    };
                },
            },
        ]));
        mockClassFindOne.mockReturnValue(makeChain({
            _id: classId,
            name: 'Grade 10',
            section: 'A',
            classOutline: 'Core Grade 10 syllabus.',
            classTeacher: { _id: new mongoose.Types.ObjectId(), name: 'Ms. Sana' },
            batches: [
                { _id: new mongoose.Types.ObjectId(), name: 'Morning Wing', students: [studentId, peerStudentId] },
            ],
            classCurriculumSections: [
                {
                    title: 'Term 1',
                    order: 0,
                    modules: [
                        { title: 'Algebra Basics', description: 'Linear equations', duration: '2 Weeks', order: 0 },
                    ],
                },
            ],
            toObject() {
                return {
                    _id: this._id,
                    name: this.name,
                    section: this.section,
                    classOutline: this.classOutline,
                    classTeacher: this.classTeacher,
                    batches: this.batches,
                    classCurriculumSections: this.classCurriculumSections,
                };
            },
        }));

        const res = makeRes();
        await getMyRoadmaps({ user: { id: studentId } } as any, res);

        expect(res.statusCode).toBe(200);
        expect(res.body.myCourses).toHaveLength(1);
        expect(res.body.myCourses[0]).toMatchObject({
            title: 'Full Stack Development',
            code: 'FS101',
            enrolledBatchName: 'Evening Batch',
            curriculumSections: [
                expect.objectContaining({ title: 'Frontend Foundations' }),
            ],
        });
        expect(res.body.myCourses[0].batches).toBeUndefined();

        expect(res.body.myClass).toMatchObject({
            name: 'Grade 10',
            enrolledBatchName: 'Morning Wing',
            classCurriculumSections: [
                expect.objectContaining({ title: 'Term 1' }),
            ],
        });
        expect(res.body.myClass.batches).toBeUndefined();
    });

    it('validates course start/end date ranges and evaluates attendance schedule windows', () => {
        // Invalid range: endDate earlier than startDate
        const invalidRange = parseCourseScheduleDates('2026-12-20', '2026-12-10');
        expect(invalidRange.ok).toBe(false);

        // Valid range
        const validRange = parseCourseScheduleDates('2026-12-10', '2026-12-30');
        expect(validRange.ok).toBe(true);

        const courseDates = { startDate: '2026-12-10', endDate: '2026-12-30' };

        // Before startDate -> not_started, attendance blocked even if teacher picks startDate
        expect(evaluateCourseSchedule(courseDates, '2026-12-08')).toMatchObject({
            status: 'not_started',
            canMarkAttendance: false,
            startDate: '2026-12-10',
            endDate: '2026-12-30',
        });
        expect(isAttendanceDateAllowedForCourse(courseDates, '2026-12-10', '2026-12-08')).toMatchObject({
            allowed: false,
            code: 'COURSE_NOT_STARTED',
        });

        // On startDate and on endDate -> active, attendance allowed
        expect(isAttendanceDateAllowedForCourse(courseDates, '2026-12-10', '2026-12-10')).toMatchObject({
            allowed: true,
            status: 'active',
        });
        expect(isAttendanceDateAllowedForCourse(courseDates, '2026-12-30', '2026-12-30')).toMatchObject({
            allowed: true,
            status: 'active',
        });

        // Active course but selected attendance date is before startDate -> blocked
        expect(isAttendanceDateAllowedForCourse(courseDates, '2026-12-09', '2026-12-15')).toMatchObject({
            allowed: false,
            code: 'DATE_OUT_OF_RANGE',
        });

        // Active course but selected attendance date is after endDate -> blocked
        expect(isAttendanceDateAllowedForCourse(courseDates, '2026-12-31', '2026-12-15')).toMatchObject({
            allowed: false,
            code: 'DATE_OUT_OF_RANGE',
        });

        // After endDate -> ended, attendance blocked
        expect(isAttendanceDateAllowedForCourse(courseDates, '2026-12-25', '2026-12-31')).toMatchObject({
            allowed: false,
            code: 'COURSE_ENDED',
        });

        // Legacy course without dates -> unscheduled, attendance allowed
        expect(isAttendanceDateAllowedForCourse({}, '2026-12-08', '2026-12-08')).toMatchObject({
            allowed: true,
            status: 'unscheduled',
        });
    });

    it('blocks teacher markAttendance before course startDate and after course endDate, and allows during active window', async () => {
        const teacherId = new mongoose.Types.ObjectId().toString();
        const studentId = new mongoose.Types.ObjectId();
        const courseId = new mongoose.Types.ObjectId().toString();
        const batchId = new mongoose.Types.ObjectId();

        const today = new Date();
        const futureStart = new Date(today.getTime() + 5 * 24 * 60 * 60 * 1000);
        const futureEnd = new Date(today.getTime() + 30 * 24 * 60 * 60 * 1000);
        const pastStart = new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000);
        const pastEnd = new Date(today.getTime() - 2 * 24 * 60 * 60 * 1000);
        const todayStr = today.toISOString().slice(0, 10);

        // 1. Course not started yet -> 400 COURSE_NOT_STARTED
        mockCourseFindById.mockReturnValueOnce(makeChain({
            _id: courseId,
            title: 'Upcoming Course',
            teacher: teacherId,
            startDate: futureStart,
            endDate: futureEnd,
            enrolledStudents: [studentId],
            batches: [{ _id: batchId, name: 'Batch 1', students: [studentId] }],
        }));
        const resNotStarted = makeRes();
        await markAttendance({
            user: { id: teacherId, role: 'teacher' },
            body: {
                courseId,
                batchId: String(batchId),
                date: todayStr,
                attendanceData: [{ studentId: String(studentId), status: 'present' }],
            },
        } as any, resNotStarted);
        expect(resNotStarted.statusCode).toBe(400);
        expect(resNotStarted.body.code).toBe('COURSE_NOT_STARTED');
        expect(mockAttendanceBulkWrite).not.toHaveBeenCalled();

        // 2. Course already ended -> 400 COURSE_ENDED
        mockCourseFindById.mockReturnValueOnce(makeChain({
            _id: courseId,
            title: 'Ended Course',
            teacher: teacherId,
            startDate: pastStart,
            endDate: pastEnd,
            enrolledStudents: [studentId],
            batches: [{ _id: batchId, name: 'Batch 1', students: [studentId] }],
        }));
        const resEnded = makeRes();
        await markAttendance({
            user: { id: teacherId, role: 'teacher' },
            body: {
                courseId,
                batchId: String(batchId),
                date: todayStr,
                attendanceData: [{ studentId: String(studentId), status: 'present' }],
            },
        } as any, resEnded);
        expect(resEnded.statusCode).toBe(400);
        expect(resEnded.body.code).toBe('COURSE_ENDED');
        expect(mockAttendanceBulkWrite).not.toHaveBeenCalled();

        // 2b. Active course but selected attendance date is after endDate -> 400 DATE_OUT_OF_RANGE
        const afterEndDateStr = new Date(futureEnd.getTime() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
        mockCourseFindById.mockReturnValueOnce(makeChain({
            _id: courseId,
            title: 'Active Course',
            teacher: teacherId,
            startDate: pastStart,
            endDate: futureEnd,
            enrolledStudents: [studentId],
            batches: [{ _id: batchId, name: 'Batch 1', students: [studentId] }],
        }));
        const resDateAfterEnd = makeRes();
        await markAttendance({
            user: { id: teacherId, role: 'teacher' },
            body: {
                courseId,
                batchId: String(batchId),
                date: afterEndDateStr,
                attendanceData: [{ studentId: String(studentId), status: 'present' }],
            },
        } as any, resDateAfterEnd);
        expect(resDateAfterEnd.statusCode).toBe(400);
        expect(resDateAfterEnd.body.code).toBe('DATE_OUT_OF_RANGE');
        expect(mockAttendanceBulkWrite).not.toHaveBeenCalled();

        // 3. Active course window -> 200 and Attendance.bulkWrite called
        mockCourseFindById.mockReturnValueOnce(makeChain({
            _id: courseId,
            title: 'Active Course',
            teacher: teacherId,
            startDate: pastStart,
            endDate: futureEnd,
            enrolledStudents: [studentId],
            batches: [{ _id: batchId, name: 'Batch 1', students: [studentId] }],
        }));
        mockAttendanceBulkWrite.mockResolvedValueOnce({ modifiedCount: 1 });
        mockUserFind.mockReturnValueOnce(makeChain([]));
        const resActive = makeRes();
        await markAttendance({
            user: { id: teacherId, role: 'teacher' },
            body: {
                courseId,
                batchId: String(batchId),
                date: todayStr,
                attendanceData: [{ studentId: String(studentId), status: 'present' }],
            },
            headers: {},
            protocol: 'https',
            get: () => 'mifl.example.com',
        } as any, resActive);
        expect(resActive.statusCode).toBe(200);
        expect(mockAttendanceBulkWrite).toHaveBeenCalledTimes(1);
    });
});
