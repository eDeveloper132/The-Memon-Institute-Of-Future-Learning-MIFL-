import { jest } from '@jest/globals';
import mongoose from 'mongoose';

/**
 * Strictly isolated unit tests for PHR 197 (Student Portal Audit) & PHR 198 (Teacher Portal Audit).
 * NEVER imports connectDB or touches the live MongoDB database.
 */

const mockUserFindById = jest.fn<any>();
const mockUserFindOneAndUpdate = jest.fn<any>();
const mockClassFindById = jest.fn<any>();
const mockClassFind = jest.fn<any>();
const mockClassFindOneAndUpdate = jest.fn<any>();
const mockClassFindByIdAndUpdate = jest.fn<any>();
const mockRoleTransition = jest.fn<any>().mockResolvedValue(undefined);
const mockNotifySendToMany = jest.fn<any>().mockResolvedValue({ notifiedCount: 0, emailedCount: 0 });
const mockCourseFindById = jest.fn<any>();
const mockCourseFind = jest.fn<any>();
const mockCourseExists = jest.fn<any>();
const mockCourseFindByIdAndUpdate = jest.fn<any>();
const mockAssignmentFindById = jest.fn<any>();
const mockAssignmentFind = jest.fn<any>();
const mockAssignmentFindOneAndDelete = jest.fn<any>();
const mockSubmissionFindOne = jest.fn<any>();
const mockSubmissionFindOneAndUpdate = jest.fn<any>();
const mockSubmissionFindById = jest.fn<any>();
const mockSubmissionCountDocuments = jest.fn<any>();
const mockSubmissionDeleteMany = jest.fn<any>();
const mockExamFindById = jest.fn<any>();
const mockExamCreate = jest.fn<any>();
const mockGradeFindOneAndUpdate = jest.fn<any>();
const mockQuizFindById = jest.fn<any>();
const mockQuizAttemptFindOne = jest.fn<any>();
const mockQuizAttemptCreate = jest.fn<any>();
const mockAttendanceFind = jest.fn<any>();
const mockNoticeFind = jest.fn<any>();
const mockEnrollmentFind = jest.fn<any>();
const mockEnrollmentFindOne = jest.fn<any>();
const mockEnrollmentFindById = jest.fn<any>();
const mockEnrollmentCreate = jest.fn<any>();
const mockEnrollmentFindOneAndUpdate = jest.fn<any>();
const mockEnrollmentFindByIdAndUpdate = jest.fn<any>();

jest.unstable_mockModule('../schemas/models/user.model.js', () => ({
    User: {
        findById: mockUserFindById,
        find: jest.fn<any>(),
        findOneAndUpdate: mockUserFindOneAndUpdate,
    },
}));

jest.unstable_mockModule('../schemas/models/class.model.js', () => ({
    Class: {
        findById: mockClassFindById,
        find: mockClassFind,
        findOneAndUpdate: mockClassFindOneAndUpdate,
        findByIdAndUpdate: mockClassFindByIdAndUpdate,
    },
}));

jest.unstable_mockModule('../schemas/models/course.model.js', () => ({
    Course: {
        findById: mockCourseFindById,
        find: mockCourseFind,
        exists: mockCourseExists,
        findByIdAndUpdate: mockCourseFindByIdAndUpdate,
    },
}));

jest.unstable_mockModule('../schemas/models/assignment.model.js', () => ({
    Assignment: {
        findById: mockAssignmentFindById,
        find: mockAssignmentFind,
        findOneAndDelete: mockAssignmentFindOneAndDelete,
    },
    Submission: {
        findOne: mockSubmissionFindOne,
        findOneAndUpdate: mockSubmissionFindOneAndUpdate,
        findById: mockSubmissionFindById,
        countDocuments: mockSubmissionCountDocuments,
        deleteMany: mockSubmissionDeleteMany,
    },
}));

jest.unstable_mockModule('../schemas/models/exam.model.js', () => ({
    Exam: { findById: mockExamFindById, find: jest.fn<any>(), create: mockExamCreate },
    Grade: { findOneAndUpdate: mockGradeFindOneAndUpdate, find: jest.fn<any>() },
}));

jest.unstable_mockModule('../schemas/models/quiz.model.js', () => ({
    Quiz: { findById: mockQuizFindById, find: jest.fn<any>(), create: jest.fn<any>() },
    QuizAttempt: { findOne: mockQuizAttemptFindOne, create: mockQuizAttemptCreate, find: jest.fn<any>() },
}));

jest.unstable_mockModule('../schemas/models/attendance.model.js', () => ({
    Attendance: { find: mockAttendanceFind, findOneAndUpdate: jest.fn<any>() },
}));

jest.unstable_mockModule('../schemas/models/notice.model.js', () => ({
    Notice: { find: mockNoticeFind, create: jest.fn<any>() },
}));

jest.unstable_mockModule('../schemas/models/enrollmentRequest.model.js', () => ({
    EnrollmentRequest: {
        find: mockEnrollmentFind,
        findOne: mockEnrollmentFindOne,
        findById: mockEnrollmentFindById,
        create: mockEnrollmentCreate,
        findOneAndUpdate: mockEnrollmentFindOneAndUpdate,
        findByIdAndUpdate: mockEnrollmentFindByIdAndUpdate,
    },
}));

jest.unstable_mockModule('../schemas/models/fee.model.js', () => ({
    Fee: { find: jest.fn<any>() },
}));

jest.unstable_mockModule('../schemas/models/material.model.js', () => ({
    Material: { find: jest.fn<any>(), create: jest.fn<any>() },
}));

jest.unstable_mockModule('../schemas/models/activityTime.model.js', () => ({
    ActivityTime: { create: jest.fn<any>(), find: jest.fn<any>() },
}));

jest.unstable_mockModule('../schemas/models/message.model.js', () => ({
    Message: { find: jest.fn<any>(), create: jest.fn<any>() },
}));

jest.unstable_mockModule('../schemas/models/department.model.js', () => ({
    Department: { find: jest.fn<any>() },
}));

jest.unstable_mockModule('../services/role.service.js', () => ({
    RoleService: { transition: mockRoleTransition },
}));

jest.unstable_mockModule('../services/notification.service.js', () => ({
    NotificationService: {
        send: jest.fn<any>().mockResolvedValue(undefined),
        sendToMany: mockNotifySendToMany,
        notifyAdmins: jest.fn<any>().mockResolvedValue(undefined),
        broadcast: jest.fn<any>().mockResolvedValue(undefined),
        getStudentParentLinks: jest.fn<any>().mockResolvedValue([]),
    },
}));

jest.unstable_mockModule('../services/mail.service.js', () => ({
    mailService: { sendMail: jest.fn<any>().mockResolvedValue(undefined) },
    getPortalBaseUrl: () => 'https://mifl.app',
}));

const { describe, it, expect, beforeEach } = await import('@jest/globals');
const studentCtrl = await import('../controllers/student.controller.js');
const teacherCtrl = await import('../controllers/teacher.controller.js');
const enrollmentCtrl = await import('../controllers/enrollment.controller.js');
const adminCtrl = await import('../controllers/admin.controller.js');

function createMockRes() {
    const json = jest.fn<any>();
    const status = jest.fn<any>().mockReturnValue({ json });
    return { status, json } as any;
}

describe('Student & Teacher Portal Audit Remediation (Isolated Mocked Unit Tests)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('S3: toStudentSafeQuiz strips correctAnswer and computes weighted maxPoints', () => {
        const safe = studentCtrl.toStudentSafeQuiz({
            _id: 'q1',
            title: 'Midterm Quiz',
            duration: 20,
            questions: [
                { _id: 'qq1', questionText: '2+2?', options: ['3', '4'], correctAnswer: 1, points: 5 },
                { _id: 'qq2', questionText: 'Capital?', options: ['A', 'B'], correctAnswer: 0 },
            ],
        });

        expect(safe.maxPoints).toBe(6);
        expect(safe.questions).toHaveLength(2);
        expect((safe.questions[0] as any).correctAnswer).toBeUndefined();
        expect((safe.questions[1] as any).correctAnswer).toBeUndefined();
        expect(safe.questions[0].points).toBe(5);
        expect(safe.questions[1].points).toBe(1);
    });

    it('S5: buildStudentNoticeQuery scopes notices to global + student currentClass only', () => {
        const now = new Date('2026-12-05T10:00:00Z');
        const classId = new mongoose.Types.ObjectId();

        const withClass = studentCtrl.buildStudentNoticeQuery(classId, now);
        expect(JSON.stringify(withClass)).toContain(String(classId));
        expect(JSON.stringify(withClass)).toContain('expiryDate');

        const withoutClass = studentCtrl.buildStudentNoticeQuery(null, now);
        const classFilter = withoutClass.$and[2] as { $or: any[] };
        expect(classFilter.$or).toEqual([
            { targetClass: { $exists: false } },
            { targetClass: null },
        ]);
    });

    it('S2: submitAssignment blocks editing already-graded work and strips grading fields', async () => {
        const assignmentId = new mongoose.Types.ObjectId().toString();
        const studentId = new mongoose.Types.ObjectId().toString();
        const courseId = new mongoose.Types.ObjectId().toString();
        const teacherId = new mongoose.Types.ObjectId().toString();

        mockAssignmentFindById.mockReturnValue({
            populate: jest.fn<any>().mockResolvedValue({
                _id: assignmentId,
                title: 'Lab 1',
                dueDate: new Date(Date.now() + 86400000),
                course: { _id: courseId, title: 'Web Dev', enrolledStudents: [studentId], batches: [] },
                teacher: teacherId,
                isArchived: false,
            }),
        });
        mockUserFindById.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue({ name: 'Student A', email: 'a@test.com', currentClass: null }),
        });
        mockSubmissionFindOne.mockResolvedValue({ _id: 'sub1', status: 'graded' });

        const resLocked = createMockRes();
        await studentCtrl.submitAssignment(
            {
                user: { id: studentId, role: 'student' },
                params: { assignmentId },
                body: { content: 'Tamper', grade: 100, status: 'graded' },
            },
            resLocked
        );
        expect(resLocked.status).toHaveBeenCalledWith(400);

        // Now allow ungraded submission and verify grade/feedback/status are NOT taken from body
        mockSubmissionFindOne.mockResolvedValue(null);
        mockSubmissionFindOneAndUpdate.mockResolvedValue({
            _id: 'sub2',
            status: 'submitted',
            content: 'Clean work',
            attachments: ['https://cdn.sanity.io/files/proj/prod/hw.pdf'],
        });

        const resOk = createMockRes();
        await studentCtrl.submitAssignment(
            {
                user: { id: studentId, role: 'student' },
                params: { assignmentId },
                body: {
                    content: 'Clean work',
                    attachments: ['https://cdn.sanity.io/files/proj/prod/hw.pdf'],
                    grade: 100,
                    feedback: 'Injected',
                    status: 'graded',
                },
            },
            resOk
        );
        expect(resOk.status).toHaveBeenCalledWith(201);
        const updatePayload = mockSubmissionFindOneAndUpdate.mock.calls[0]?.[1] as { $set: Record<string, any> };
        expect(updatePayload.$set.grade).toBeUndefined();
        expect(updatePayload.$set.feedback).toBeUndefined();
        expect(updatePayload.$set.gradedBy).toBeUndefined();
        expect(updatePayload.$set.status).toBe('submitted');
    });

    it('T2: resolveTargetStudents never widens scope when an invalid or unknown batch is specified', async () => {
        const courseId = new mongoose.Types.ObjectId().toString();
        mockCourseFindById.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue({
                title: 'AI 101',
                enrolledStudents: ['s1', 's2', 's3'],
                batches: [{ _id: 'b-real', name: 'Batch A', students: ['s1'] }],
            }),
        });

        const invalidRes = await teacherCtrl.resolveTargetStudents({ courseId, batch: 'non-existent-batch' });
        expect(invalidRes.invalidBatch).toBe(true);
        expect(invalidRes.studentIds).toEqual([]);

        const validRes = await teacherCtrl.resolveTargetStudents({ courseId, batch: 'b-real' });
        expect(validRes.invalidBatch).toBeUndefined();
        expect(validRes.studentIds).toEqual(['s1']);
    });

    it('T6: deleteAssignment archives instead of deleting when submissions already exist', async () => {
        const assignmentId = new mongoose.Types.ObjectId().toString();
        const teacherId = new mongoose.Types.ObjectId().toString();
        const saveMock = jest.fn<any>().mockResolvedValue(undefined);
        const assignmentDoc = {
            _id: assignmentId,
            teacher: teacherId,
            isArchived: false,
            save: saveMock,
        };

        mockAssignmentFindById.mockResolvedValue(assignmentDoc);
        mockSubmissionCountDocuments.mockResolvedValue(3);

        const res = createMockRes();
        await teacherCtrl.deleteAssignment(
            { user: { id: teacherId, role: 'teacher' }, params: { id: assignmentId } },
            res
        );

        expect(res.status).toHaveBeenCalledWith(200);
        expect(assignmentDoc.isArchived).toBe(true);
        expect(saveMock).toHaveBeenCalledTimes(1);
        expect(mockSubmissionDeleteMany).not.toHaveBeenCalled();
        expect(mockAssignmentFindOneAndDelete).not.toHaveBeenCalled();
    });

    it('T5 & T7: gradeSubmission blocks unauthorized teachers and out-of-range grades', async () => {
        const submissionId = new mongoose.Types.ObjectId().toString();
        const ownerTeacherId = new mongoose.Types.ObjectId().toString();
        const otherTeacherId = new mongoose.Types.ObjectId().toString();

        mockSubmissionFindById.mockResolvedValue({
            _id: submissionId,
            student: 'stu-1',
            assignment: 'a1',
        });
        mockAssignmentFindById.mockReturnValue({
            populate: jest.fn<any>().mockResolvedValue({
                _id: 'a1',
                title: 'HW 1',
                teacher: ownerTeacherId,
                maxPoints: 50,
                course: { title: 'Math' },
            }),
        });

        // Different teacher -> 403
        const resForbidden = createMockRes();
        await teacherCtrl.gradeSubmission(
            {
                user: { id: otherTeacherId, role: 'teacher' },
                params: { submissionId },
                body: { grade: 40, feedback: 'Nice' },
            },
            resForbidden
        );
        expect(resForbidden.status).toHaveBeenCalledWith(403);

        // Owner teacher with grade > maxPoints -> 400
        const resRange = createMockRes();
        await teacherCtrl.gradeSubmission(
            {
                user: { id: ownerTeacherId, role: 'teacher' },
                params: { submissionId },
                body: { grade: 99, feedback: 'Too high' },
            },
            resRange
        );
        expect(resRange.status).toHaveBeenCalledWith(400);
    });

    it('T7: recordGrade rejects out-of-range marks and students outside exam roster', async () => {
        const examId = new mongoose.Types.ObjectId().toString();
        const teacherId = new mongoose.Types.ObjectId().toString();
        const courseId = new mongoose.Types.ObjectId().toString();
        const enrolledStudentId = new mongoose.Types.ObjectId().toString();
        const outsiderStudentId = new mongoose.Types.ObjectId().toString();

        mockExamFindById.mockReturnValue({
            populate: jest.fn<any>().mockReturnValue({
                populate: jest.fn<any>().mockResolvedValue({
                    _id: examId,
                    title: 'Final Exam',
                    maxMarks: 100,
                    course: { _id: courseId, title: 'Math', teacher: teacherId, enrolledStudents: [enrolledStudentId], batches: [] },
                    class: null,
                }),
            }),
        });

        // Out-of-bounds marks -> 400
        const resBounds = createMockRes();
        await teacherCtrl.recordGrade(
            {
                user: { id: teacherId, role: 'teacher' },
                body: { examId, studentId: enrolledStudentId, obtainedMarks: 150 },
            },
            resBounds
        );
        expect(resBounds.status).toHaveBeenCalledWith(400);

        // Student not in exam roster -> 403
        const resOutsider = createMockRes();
        await teacherCtrl.recordGrade(
            {
                user: { id: teacherId, role: 'teacher' },
                body: { examId, studentId: outsiderStudentId, obtainedMarks: 80 },
            },
            resOutsider
        );
        expect(resOutsider.status).toHaveBeenCalledWith(403);

        // Empty roster must fail closed (403), NOT allow grading arbitrary students
        mockExamFindById.mockReturnValue({
            populate: jest.fn<any>().mockReturnValue({
                populate: jest.fn<any>().mockResolvedValue({
                    _id: examId,
                    title: 'Empty Roster Exam',
                    maxMarks: 100,
                    course: { _id: courseId, title: 'Math', teacher: teacherId, enrolledStudents: [], batches: [] },
                    class: null,
                }),
            }),
        });
        const resEmptyRoster = createMockRes();
        await teacherCtrl.recordGrade(
            {
                user: { id: teacherId, role: 'teacher' },
                body: { examId, studentId: outsiderStudentId, obtainedMarks: 70 },
            },
            resEmptyRoster
        );
        expect(resEmptyRoster.status).toHaveBeenCalledWith(403);
    });

    it('PHR 200: attemptQuiz enforces upper duration time window server-side', async () => {
        const quizId = new mongoose.Types.ObjectId().toString();
        const studentId = new mongoose.Types.ObjectId().toString();
        const courseId = new mongoose.Types.ObjectId().toString();

        mockQuizFindById.mockResolvedValue({
            _id: quizId,
            title: 'Timed Quiz',
            course: courseId,
            isActive: true,
            duration: 10, // 10 mins
            startTime: new Date(Date.now() - 25 * 60 * 1000), // started 25 mins ago -> closed
            questions: [{ questionText: 'Q1', options: ['A', 'B'], correctAnswer: 0, points: 1 }],
        });
        mockCourseExists.mockResolvedValue({ _id: courseId });
        mockCourseFindById.mockReturnValueOnce({
            select: jest.fn<any>().mockResolvedValue({
                _id: courseId,
                enrolledStudents: [studentId],
                batches: [],
            }),
        });

        const res = createMockRes();
        await studentCtrl.attemptQuiz(
            {
                user: { id: studentId, role: 'student' },
                params: { quizId },
                body: { answers: [{ questionIndex: 0, selectedOption: 0 }] },
            },
            res
        );
        expect(res.status).toHaveBeenCalledWith(400);
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({ message: 'Quiz submission window has closed' })
        );
    });

    it('PHR 200: enrollCourse routes through canonical EnrollmentRequest instead of direct bypass', async () => {
        const courseId = new mongoose.Types.ObjectId().toString();
        const studentId = new mongoose.Types.ObjectId().toString();
        const batchId = new mongoose.Types.ObjectId();
        const saveSpy = jest.fn<any>();

        mockCourseFindById.mockResolvedValue({
            _id: courseId,
            title: 'Data Science',
            enrollmentFee: 5000,
            enrolledStudents: [],
            batches: [{ _id: batchId, name: 'Morning Batch', students: [] }],
            save: saveSpy,
        });
        mockEnrollmentFindOneAndUpdate.mockResolvedValue({
            value: {
                _id: 'req-1',
                student: studentId,
                targetType: 'Course',
                targetId: courseId,
                batchId,
                batchName: 'Morning Batch',
                status: 'pending',
            },
            lastErrorObject: { updatedExisting: false },
        });
        mockUserFindById.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue({ name: 'Student B', email: 'b@test.com', role: 'student' }),
        });

        const res = createMockRes();
        await studentCtrl.enrollCourse(
            {
                user: { id: studentId, role: 'student' },
                params: { courseId },
                body: { batchId: String(batchId) },
                headers: {},
                protocol: 'https',
                get: () => 'mifl.app',
            },
            res
        );

        expect(res.status).toHaveBeenCalledWith(202);
        expect(saveSpy).not.toHaveBeenCalled();
        expect(mockEnrollmentFindOneAndUpdate).toHaveBeenCalledWith(
            { student: studentId, targetType: 'Course', targetId: courseId, status: 'pending' },
            expect.objectContaining({
                $setOnInsert: expect.objectContaining({
                    student: studentId,
                    targetType: 'Course',
                    targetId: courseId,
                    feeAtTimeOfApplication: 5000,
                }),
            }),
            expect.objectContaining({ upsert: true, includeResultMetadata: true })
        );
    });

    it('PHR 200: createExam blocks teachers from attaching unassigned classes', async () => {
        const teacherId = new mongoose.Types.ObjectId().toString();
        const otherTeacherId = new mongoose.Types.ObjectId().toString();
        const courseId = new mongoose.Types.ObjectId().toString();
        const unassignedClassId = new mongoose.Types.ObjectId().toString();

        mockClassFindById.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue({
                _id: unassignedClassId,
                name: 'Class 9B',
                classTeacher: otherTeacherId,
                students: [],
                batches: [],
            }),
        });
        mockCourseFindById.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue({
                _id: courseId,
                title: 'Physics',
                teacher: teacherId,
                enrolledStudents: [],
                batches: [],
            }),
        });

        const res = createMockRes();
        await teacherCtrl.createExam(
            {
                user: { id: teacherId, role: 'teacher' },
                body: {
                    title: 'Midterm',
                    course: courseId,
                    class: unassignedClassId,
                    date: '2026-12-20',
                    maxMarks: 100,
                },
            },
            res
        );

        expect(res.status).toHaveBeenCalledWith(403);
        expect(mockExamCreate).not.toHaveBeenCalled();
    });

    it('PHR 200: enrollment enforces capacity on apply and guards state/capacity/one-class invariants on approval', async () => {
        const studentId = new mongoose.Types.ObjectId().toString();
        const classId = new mongoose.Types.ObjectId().toString();
        const otherClassId = new mongoose.Types.ObjectId().toString();
        const reqId = new mongoose.Types.ObjectId().toString();
        const adminId = new mongoose.Types.ObjectId().toString();

        // 1. applyForEnrollment rejects full class with 409
        mockUserFindById.mockResolvedValue({ _id: studentId, currentClass: null });
        mockClassFindById.mockResolvedValue({
            _id: classId,
            name: 'Class 10A',
            capacity: 2,
            students: ['u1', 'u2'],
            batches: [],
        });

        const resFullApply = createMockRes();
        await enrollmentCtrl.applyForEnrollment(
            {
                user: { id: studentId, role: 'student' },
                body: { targetType: 'Class', targetId: classId },
            },
            resFullApply
        );
        expect(resFullApply.status).toHaveBeenCalledWith(409);

        // 2. processEnrollmentRequest rejects already-processed request with 409
        mockEnrollmentFindById.mockResolvedValue({
            _id: reqId,
            student: studentId,
            targetType: 'Class',
            targetId: classId,
            status: 'approved',
        });

        const resAlreadyProcessed = createMockRes();
        await adminCtrl.processEnrollmentRequest(
            {
                user: { id: adminId, role: 'admin' },
                params: { id: reqId },
                body: { status: 'denied' },
            },
            resAlreadyProcessed
        );
        expect(resAlreadyProcessed.status).toHaveBeenCalledWith(409);

        // 3. processEnrollmentRequest rejects approving a second active class with 409
        mockEnrollmentFindById.mockResolvedValue({
            _id: reqId,
            student: studentId,
            targetType: 'Class',
            targetId: classId,
            status: 'pending',
        });
        mockClassFindById.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue({
                _id: classId,
                name: 'Class 10A',
                capacity: 30,
                students: [],
                batches: [],
            }),
        });
        mockUserFindById.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue({
                _id: studentId,
                name: 'Student C',
                currentClass: otherClassId,
            }),
        });

        const resSecondClass = createMockRes();
        await adminCtrl.processEnrollmentRequest(
            {
                user: { id: adminId, role: 'admin' },
                params: { id: reqId },
                body: { status: 'approved' },
            },
            resSecondClass
        );
        expect(resSecondClass.status).toHaveBeenCalledWith(409);
        expect(mockEnrollmentFindOneAndUpdate).not.toHaveBeenCalled();
    });

    it('PHR 202: atomic capacity race and partial approval failure perform full compensating rollback', async () => {
        const studentId = new mongoose.Types.ObjectId().toString();
        const classId = new mongoose.Types.ObjectId().toString();
        const reqId = new mongoose.Types.ObjectId().toString();
        const adminId = new mongoose.Types.ObjectId().toString();

        // 1. Atomic capacity race: preflight saw 1/2 seats, but concurrent write filled class before Class.findOneAndUpdate
        mockEnrollmentFindById.mockResolvedValue({
            _id: reqId,
            student: studentId,
            targetType: 'Class',
            targetId: classId,
            status: 'pending',
        });
        mockClassFindById.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue({
                _id: classId,
                name: 'Class 10A',
                capacity: 2,
                students: ['u1'],
                batches: [],
            }),
        });
        mockUserFindById.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue({ _id: studentId, name: 'Student D', currentClass: null }),
        });
        mockEnrollmentFindOneAndUpdate.mockResolvedValue({
            _id: reqId,
            student: studentId,
            targetType: 'Class',
            targetId: classId,
            status: 'approved',
        });
        mockClassFindOneAndUpdate.mockResolvedValue(null); // atomic capacity guard failed!

        const resCapRace = createMockRes();
        await adminCtrl.processEnrollmentRequest(
            { user: { id: adminId, role: 'admin' }, params: { id: reqId }, body: { status: 'approved' } },
            resCapRace
        );
        expect(resCapRace.status).toHaveBeenCalledWith(409);
        // Verify batch-aware $setUnion capacity predicate was sent to Class.findOneAndUpdate
        const capFilterArg = JSON.stringify(mockClassFindOneAndUpdate.mock.calls[0]?.[0] || {});
        expect(capFilterArg).toContain('batches.students');
        expect(capFilterArg).toContain('$setUnion');
        expect(capFilterArg).toContain('$reduce');
        expect(mockEnrollmentFindByIdAndUpdate).toHaveBeenCalledWith(
            reqId,
            expect.objectContaining({ $set: { status: 'pending' } })
        );
        expect(mockUserFindOneAndUpdate).not.toHaveBeenCalled();

        // 2. Partial failure rollback: Class seat reserved + User.currentClass set, then RoleService.transition throws
        jest.clearAllMocks();
        mockEnrollmentFindById.mockResolvedValue({
            _id: reqId,
            student: studentId,
            targetType: 'Class',
            targetId: classId,
            status: 'pending',
        });
        mockClassFindById.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue({
                _id: classId,
                name: 'Class 10A',
                capacity: 10,
                students: [],
                batches: [],
            }),
        });
        mockUserFindById.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue({ _id: studentId, name: 'Student D', currentClass: null }),
        });
        mockEnrollmentFindOneAndUpdate.mockResolvedValue({
            _id: reqId,
            student: studentId,
            targetType: 'Class',
            targetId: classId,
            status: 'approved',
        });
        mockClassFindOneAndUpdate.mockResolvedValue({ _id: classId, students: [studentId] });
        mockUserFindOneAndUpdate.mockResolvedValue({ _id: studentId, currentClass: classId });
        mockRoleTransition.mockRejectedValueOnce(new Error('Role DB failure'));

        const resPartialFail = createMockRes();
        await adminCtrl.processEnrollmentRequest(
            { user: { id: adminId, role: 'admin' }, params: { id: reqId }, body: { status: 'approved' } },
            resPartialFail
        );
        expect(resPartialFail.status).toHaveBeenCalledWith(500);
        // Verify full compensating rollback in reverse order: User.currentClass unset, Class $pull, Request pending
        expect(mockUserFindOneAndUpdate).toHaveBeenCalledWith(
            { _id: studentId, currentClass: classId },
            { $unset: { currentClass: '' } }
        );
        expect(mockClassFindByIdAndUpdate).toHaveBeenCalledWith(
            classId,
            { $pull: { students: studentId } }
        );
        expect(mockEnrollmentFindByIdAndUpdate).toHaveBeenCalledWith(
            reqId,
            expect.objectContaining({ $set: { status: 'pending' } })
        );
    });

    it('PHR 202: duplicate-pending race in applyForEnrollment returns 409 via atomic upsert', async () => {
        const studentId = new mongoose.Types.ObjectId().toString();
        const courseId = new mongoose.Types.ObjectId().toString();
        const batchId = new mongoose.Types.ObjectId();

        mockUserFindById.mockResolvedValue({ _id: studentId, currentClass: null });
        mockCourseFindById.mockResolvedValue({
            _id: courseId,
            title: 'AI',
            enrollmentFee: 1000,
            enrolledStudents: [],
            batches: [{ _id: batchId, name: 'Batch A', students: [] }],
        });
        mockEnrollmentFindOneAndUpdate.mockResolvedValue({
            value: { _id: 'existing-req' },
            lastErrorObject: { updatedExisting: true },
        });

        const res = createMockRes();
        await enrollmentCtrl.applyForEnrollment(
            { user: { id: studentId, role: 'student' }, body: { targetType: 'Course', targetId: courseId, batchId: String(batchId) } },
            res
        );
        expect(res.status).toHaveBeenCalledWith(409);
    });

    it('PHR 202: exam rejects disjoint class/course pair and intersects cohort in recordGrade', async () => {
        const teacherId = new mongoose.Types.ObjectId().toString();
        const courseId = new mongoose.Types.ObjectId().toString();
        const classId = new mongoose.Types.ObjectId().toString();
        const examId = new mongoose.Types.ObjectId().toString();
        const sClassOnly = new mongoose.Types.ObjectId().toString();
        const sCourseOnly = new mongoose.Types.ObjectId().toString();
        const sShared = new mongoose.Types.ObjectId().toString();

        // 1. Disjoint class & course -> createExam rejects with 400
        mockClassFindById.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue({
                _id: classId,
                name: 'Class 8A',
                classTeacher: teacherId,
                students: [sClassOnly],
                batches: [],
            }),
        });
        mockCourseFindById.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue({
                _id: courseId,
                title: 'Advanced Rust',
                teacher: teacherId,
                enrolledStudents: [sCourseOnly],
                batches: [],
            }),
        });

        const resMismatch = createMockRes();
        await teacherCtrl.createExam(
            {
                user: { id: teacherId, role: 'teacher' },
                body: { title: 'Quiz 1', course: courseId, class: classId, date: '2026-12-22', maxMarks: 50 },
            },
            resMismatch
        );
        expect(resMismatch.status).toHaveBeenCalledWith(400);
        expect(mockExamCreate).not.toHaveBeenCalled();

        // 2. Overlapping class & course -> recordGrade rejects class-only student (not in course) with 403
        mockExamFindById.mockReturnValue({
            populate: jest.fn<any>().mockReturnValue({
                populate: jest.fn<any>().mockResolvedValue({
                    _id: examId,
                    title: 'Shared Exam',
                    maxMarks: 100,
                    class: { _id: classId, classTeacher: teacherId, students: [sClassOnly, sShared], batches: [] },
                    course: { _id: courseId, teacher: teacherId, enrolledStudents: [sShared, sCourseOnly], batches: [] },
                }),
            }),
        });

        const resNonOverlap = createMockRes();
        await teacherCtrl.recordGrade(
            {
                user: { id: teacherId, role: 'teacher' },
                body: { examId, studentId: sClassOnly, obtainedMarks: 75 },
            },
            resNonOverlap
        );
        expect(resNonOverlap.status).toHaveBeenCalledWith(403);

        // 3. Overlapping class & course -> createExam notifies ONLY intersection cohort [sShared]
        jest.clearAllMocks();
        mockClassFindById.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue({
                _id: classId,
                name: 'Class 8A',
                classTeacher: teacherId,
                students: [sClassOnly, sShared],
                batches: [],
            }),
        });
        mockCourseFindById.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue({
                _id: courseId,
                title: 'Shared Physics',
                teacher: teacherId,
                enrolledStudents: [sShared, sCourseOnly],
                batches: [],
            }),
        });
        mockExamCreate.mockResolvedValue({
            _id: examId,
            title: 'Shared Exam',
            date: new Date('2026-12-22'),
            maxMarks: 100,
        });

        const resCreateShared = createMockRes();
        await teacherCtrl.createExam(
            {
                user: { id: teacherId, role: 'teacher' },
                body: { title: 'Shared Exam', course: courseId, class: classId, date: '2026-12-22', maxMarks: 100 },
                headers: {},
                protocol: 'https',
                get: () => 'mifl.app',
            },
            resCreateShared
        );
        expect(resCreateShared.status).toHaveBeenCalledWith(201);
        expect(mockNotifySendToMany).toHaveBeenCalledWith(
            expect.objectContaining({
                recipientIds: [sShared],
            })
        );
    });
});
