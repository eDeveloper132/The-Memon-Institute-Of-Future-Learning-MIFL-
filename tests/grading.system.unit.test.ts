import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import mongoose from 'mongoose';
import fs from 'fs';
import path from 'path';

/**
 * Strictly isolated unit tests for PHR 235 Overall Grading System Remediation:
 * - Exam creation schema/payload alignment (type, weightage, passingMarks)
 * - Quiz optional class/batch cohort persistence & student visibility/attempt enforcement
 * - Unified 90/80/70/60 grading scale & weighted course final-grade summaries
 * - Student & Parent results APIs and portal UI safety invariants
 *
 * NEVER imports connectDB or touches the live MongoDB database.
 */

// Capture real Exam schema before mocking models so we can run offline `validateSync()`
const realExamModule = await import('../schemas/models/exam.model.js');
const RealExamModel = realExamModule.Exam;

const mockExamCreate = jest.fn<any>();
const mockExamFindById = jest.fn<any>();
const mockGradeFindOneAndUpdate = jest.fn<any>();
const mockGradeFind = jest.fn<any>();
const mockQuizCreate = jest.fn<any>();
const mockQuizFind = jest.fn<any>();
const mockQuizFindById = jest.fn<any>();
const mockQuizAttemptFind = jest.fn<any>();
const mockQuizAttemptFindOne = jest.fn<any>();
const mockQuizAttemptCreate = jest.fn<any>();
const mockClassFindById = jest.fn<any>();
const mockClassFind = jest.fn<any>();
const mockCourseFindById = jest.fn<any>();
const mockCourseFind = jest.fn<any>();
const mockUserFindById = jest.fn<any>();
const mockUserFindOne = jest.fn<any>();
const mockNotifySend = jest.fn<any>().mockResolvedValue({ notified: true, emailed: false });
const mockNotifySendToMany = jest.fn<any>().mockResolvedValue({ notifiedCount: 0, emailedCount: 0 });
const mockGetStudentParentLinks = jest.fn<any>().mockResolvedValue([]);

jest.unstable_mockModule('../schemas/models/exam.model.js', () => ({
    Exam: {
        create: mockExamCreate,
        findById: mockExamFindById,
        find: jest.fn<any>(),
    },
    Grade: {
        findOneAndUpdate: mockGradeFindOneAndUpdate,
        find: mockGradeFind,
    },
}));

jest.unstable_mockModule('../schemas/models/quiz.model.js', () => ({
    Quiz: {
        create: mockQuizCreate,
        find: mockQuizFind,
        findById: mockQuizFindById,
    },
    QuizAttempt: {
        find: mockQuizAttemptFind,
        findOne: mockQuizAttemptFindOne,
        create: mockQuizAttemptCreate,
    },
}));

jest.unstable_mockModule('../schemas/models/class.model.js', () => ({
    Class: {
        findById: mockClassFindById,
        find: mockClassFind,
    },
}));

jest.unstable_mockModule('../schemas/models/course.model.js', () => ({
    Course: {
        findById: mockCourseFindById,
        find: mockCourseFind,
        exists: jest.fn<any>(),
    },
}));

jest.unstable_mockModule('../schemas/models/user.model.js', () => ({
    User: {
        findById: mockUserFindById,
        findOne: mockUserFindOne,
        find: jest.fn<any>(),
    },
}));

jest.unstable_mockModule('../services/notification.service.js', () => ({
    NotificationService: {
        send: mockNotifySend,
        sendToMany: mockNotifySendToMany,
        notifyAdmins: jest.fn<any>().mockResolvedValue(undefined),
        broadcast: jest.fn<any>().mockResolvedValue(undefined),
        getStudentParentLinks: mockGetStudentParentLinks,
    },
}));

jest.unstable_mockModule('../services/mail.service.js', () => ({
    sendMail: jest.fn<any>().mockResolvedValue(true),
    mailService: { sendMail: jest.fn<any>().mockResolvedValue(true) },
    getPortalBaseUrl: jest.fn<any>(() => 'https://mifl.edu.pk'),
}));

const {
    calculateLetterGrade,
    enrichGradeRecords,
    computeCourseWeightedSummaries,
} = await import('../services/grading.service.js');
const { createExam, recordGrade, createQuiz } = await import('../controllers/teacher.controller.js');
const { getMyResults, getAvailableQuizzes, attemptQuiz } = await import('../controllers/student.controller.js');
const { getChildResults } = await import('../controllers/parent.controller.js');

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

describe('Overall Grading System Remediation (PHR 235)', () => {
    const teacherId = new mongoose.Types.ObjectId().toString();
    const studentInCohort = new mongoose.Types.ObjectId().toString();
    const studentOtherBatch = new mongoose.Types.ObjectId().toString();
    const parentId = new mongoose.Types.ObjectId().toString();
    const courseId = new mongoose.Types.ObjectId().toString();
    const classId = new mongoose.Types.ObjectId().toString();
    const batch1Id = new mongoose.Types.ObjectId().toString();
    const batch2Id = new mongoose.Types.ObjectId().toString();
    const examId = new mongoose.Types.ObjectId().toString();

    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('grading.service enforces unified 90/80/70/60 scale and computes weighted course final grades', () => {
        expect(calculateLetterGrade(90, 100)).toBe('A');
        expect(calculateLetterGrade(89, 100)).toBe('B');
        expect(calculateLetterGrade(80, 100)).toBe('B');
        expect(calculateLetterGrade(70, 100)).toBe('C');
        expect(calculateLetterGrade(60, 100)).toBe('D');
        expect(calculateLetterGrade(59, 100)).toBe('F');

        const sampleResults = [
            {
                _id: 'g1',
                obtainedMarks: 45,
                feedback: 'Great work',
                exam: { _id: 'e1', title: 'Midterm', type: 'midterm', maxMarks: 50, passingMarks: 25, weightage: 40, course: { _id: courseId, title: 'Web Dev' } },
            },
            {
                _id: 'g2',
                obtainedMarks: 70,
                feedback: 'Solid final',
                exam: { _id: 'e2', title: 'Final', type: 'final', maxMarks: 100, passingMarks: 60, weightage: 60, course: { _id: courseId, title: 'Web Dev' } },
            },
        ];

        // Weighted: (90% * 40 + 70% * 60) / 100 = (3600 + 4200) / 100 = 78.0% -> C
        const summaries = computeCourseWeightedSummaries(sampleResults);
        expect(summaries).toHaveLength(1);
        expect(summaries[0]).toMatchObject({
            courseId,
            courseTitle: 'Web Dev',
            examCount: 2,
            gradedWeightage: 100,
            finalPercentage: 78,
            letterGrade: 'C',
            calculationMode: 'weighted',
            passedCount: 2,
            failedCount: 0,
        });

        const enriched = enrichGradeRecords(sampleResults);
        expect(enriched[0].letterGrade).toBe('A');
        expect(enriched[0].passed).toBe(true);
        expect(enriched[0].feedback).toBe('Great work');
        expect(enriched[1].letterGrade).toBe('C');
    });

    it('createExam validates type/weightage/passingMarks and produces a schema-valid Exam payload', async () => {
        // 1. Invalid exam type -> 400
        const resBadType = makeRes();
        await createExam({
            user: { id: teacherId, role: 'teacher' },
            body: { title: 'Test', course: courseId, type: 'oral', date: '2026-12-15', maxMarks: 100, weightage: 30 },
        }, resBadType);
        expect(resBadType.statusCode).toBe(400);

        // 2. Out-of-range weightage -> 400
        mockCourseFindById.mockReturnValueOnce(makeChain({
            _id: courseId,
            title: 'Web Dev',
            teacher: teacherId,
            enrolledStudents: [studentInCohort],
            batches: [],
        }));
        const resBadWeight = makeRes();
        await createExam({
            user: { id: teacherId, role: 'teacher' },
            body: { title: 'Test', course: courseId, type: 'final', date: '2026-12-15', maxMarks: 100, weightage: 150 },
        }, resBadWeight);
        expect(resBadWeight.statusCode).toBe(400);
        expect(mockExamCreate).not.toHaveBeenCalled();

        // 3. Valid payload passes real Mongoose Exam schema validation (validateSync() === undefined)
        mockCourseFindById.mockReturnValueOnce(makeChain({
            _id: courseId,
            title: 'Web Dev',
            teacher: teacherId,
            enrolledStudents: [studentInCohort],
            batches: [],
        }));
        mockExamCreate.mockImplementationOnce(async (payload: any) => {
            const validationErr = new RealExamModel(payload).validateSync();
            expect(validationErr).toBeUndefined();
            return { _id: examId, ...payload };
        });

        const resOk = makeRes();
        await createExam({
            user: { id: teacherId, role: 'teacher' },
            body: {
                title: 'Midterm Exam',
                course: courseId,
                type: 'midterm',
                date: '2026-12-15',
                maxMarks: 100,
                passingMarks: 50,
                weightage: 40,
            },
        }, resOk);
        expect(resOk.statusCode).toBe(201);
        expect(mockExamCreate).toHaveBeenCalledWith(expect.objectContaining({
            title: 'Midterm Exam',
            type: 'midterm',
            maxMarks: 100,
            passingMarks: 50,
            weightage: 40,
        }));
    });

    it('recordGrade includes canonical letterGrade in student and parent notifications', async () => {
        mockExamFindById.mockReturnValueOnce(makeChain({
            _id: examId,
            title: 'Final Exam',
            maxMarks: 100,
            course: { _id: courseId, title: 'Web Dev', teacher: teacherId, enrolledStudents: [studentInCohort], batches: [] },
            class: null,
        }));
        mockGradeFindOneAndUpdate.mockResolvedValueOnce({
            _id: new mongoose.Types.ObjectId(),
            exam: examId,
            student: studentInCohort,
            obtainedMarks: 92,
            feedback: 'Excellent',
        });
        mockUserFindById.mockReturnValueOnce(makeChain({ _id: studentInCohort, name: 'Ali', parent: parentId }));

        const res = makeRes();
        await recordGrade({
            user: { id: teacherId, role: 'teacher' },
            body: { examId, studentId: studentInCohort, obtainedMarks: 92, remarks: 'Excellent' },
        }, res);
        expect(res.statusCode).toBe(200);
        expect(mockNotifySend).toHaveBeenCalledTimes(2);
        expect((mockNotifySend.mock.calls[0]?.[0] as any)?.data?.grade).toBe('A');
        expect((mockNotifySend.mock.calls[1]?.[0] as any)?.data?.grade).toBe('A');
    });

    it('createQuiz persists optional class/batch and student endpoints enforce quiz cohort scoping', async () => {
        const courseDoc = {
            _id: courseId,
            title: 'Web Dev',
            teacher: teacherId,
            enrolledStudents: [],
            batches: [
                { _id: batch1Id, name: 'Batch A', students: [studentInCohort] },
                { _id: batch2Id, name: 'Batch B', students: [studentOtherBatch] },
            ],
        };
        const classDoc = {
            _id: classId,
            name: 'Class 9',
            classTeacher: teacherId,
            students: [studentInCohort],
            batches: [],
        };

        // 1. Teacher creates a batch-scoped quiz -> persists class & batch
        mockClassFindById.mockReturnValueOnce(makeChain(classDoc));
        mockCourseFindById.mockReturnValueOnce(makeChain(courseDoc));
        const scopedQuizId = new mongoose.Types.ObjectId().toString();
        mockQuizCreate.mockImplementationOnce(async (payload: any) => ({ _id: scopedQuizId, ...payload }));

        const resCreate = makeRes();
        await createQuiz({
            user: { id: teacherId, role: 'teacher' },
            body: {
                title: 'Batch A Quiz',
                course: courseId,
                class: classId,
                batch: batch1Id,
                duration: 15,
                startTime: new Date(Date.now() - 60_000).toISOString(),
                questions: [{ questionText: '2+2?', options: ['3', '4'], correctAnswer: 1, points: 1 }],
            },
        }, resCreate);
        expect(resCreate.statusCode).toBe(201);
        expect(mockQuizCreate).toHaveBeenCalledWith(expect.objectContaining({
            course: courseId,
            class: classId,
            batch: batch1Id,
        }));

        // 2. Out-of-batch student calls getAvailableQuizzes -> sees legacy course-wide quiz ONLY, NOT Batch A quiz
        const legacyQuizId = new mongoose.Types.ObjectId().toString();
        const batchQuiz = {
            _id: scopedQuizId,
            title: 'Batch A Quiz',
            course: { _id: courseId, title: 'Web Dev' },
            class: classId,
            batch: batch1Id,
            duration: 15,
            startTime: new Date(Date.now() - 60_000),
            isActive: true,
            questions: [{ questionText: '2+2?', options: ['3', '4'], correctAnswer: 1, points: 1 }],
        };
        const legacyQuiz = {
            _id: legacyQuizId,
            title: 'Course-Wide Quiz',
            course: { _id: courseId, title: 'Web Dev' },
            duration: 15,
            startTime: new Date(Date.now() - 60_000),
            isActive: true,
            questions: [{ questionText: '1+1?', options: ['1', '2'], correctAnswer: 1, points: 1 }],
        };

        mockCourseFind.mockReturnValueOnce(makeChain([courseDoc]));
        mockQuizFind.mockReturnValueOnce(makeChain([batchQuiz, legacyQuiz]));
        mockClassFind.mockReturnValueOnce(makeChain([classDoc]));
        mockUserFindById.mockReturnValueOnce(makeChain({ currentClass: null }));
        mockQuizAttemptFind.mockResolvedValueOnce([]);

        const resAvail = makeRes();
        await getAvailableQuizzes({ user: { id: studentOtherBatch, role: 'student' }, query: {} }, resAvail);
        expect(resAvail.statusCode).toBe(200);
        expect(resAvail.body.quizzes).toHaveLength(1);
        expect(resAvail.body.quizzes[0]._id).toBe(legacyQuizId);
        // Ensure answer key is stripped
        expect(resAvail.body.quizzes[0].questions[0].correctAnswer).toBeUndefined();

        // 3. Out-of-batch student tries to attempt Batch A quiz directly -> 403
        mockQuizFindById.mockResolvedValueOnce(batchQuiz);
        mockCourseFindById.mockReturnValueOnce(makeChain(courseDoc));
        mockClassFindById.mockReturnValueOnce(makeChain(classDoc));
        mockUserFindById.mockReturnValueOnce(makeChain({ currentClass: null }));

        const resForbidden = makeRes();
        await attemptQuiz({
            params: { quizId: scopedQuizId },
            user: { id: studentOtherBatch, role: 'student' },
            body: { answers: [{ questionIndex: 0, selectedOption: 1 }] },
        }, resForbidden);
        expect(resForbidden.statusCode).toBe(403);
        expect(mockQuizAttemptCreate).not.toHaveBeenCalled();
    });

    it('getMyResults and getChildResults return unified grades and weighted courseSummaries', async () => {
        const mockGrades = [
            {
                _id: 'g1',
                obtainedMarks: 85,
                feedback: 'Well done',
                exam: { _id: examId, title: 'Midterm', type: 'midterm', maxMarks: 100, passingMarks: 50, weightage: 50, course: { _id: courseId, title: 'Web Dev' } },
            },
        ];

        // Student results
        mockGradeFind.mockReturnValueOnce(makeChain(mockGrades));
        const resStu = makeRes();
        await getMyResults({ user: { id: studentInCohort, role: 'student' }, query: {} }, resStu);
        expect(resStu.statusCode).toBe(200);
        expect(resStu.body.results[0].letterGrade).toBe('B');
        expect(resStu.body.courseSummaries[0]).toMatchObject({ finalPercentage: 85, letterGrade: 'B', gradedWeightage: 50 });

        // Parent results invalid ObjectId -> 400
        const resBadChild = makeRes();
        await getChildResults({ user: { id: parentId, role: 'parent' }, query: { childId: 'invalid-id' } }, resBadChild);
        expect(resBadChild.statusCode).toBe(400);

        // Parent results valid child -> matches student scale identically
        mockUserFindOne.mockResolvedValueOnce({ _id: studentInCohort, parent: parentId, role: 'student' });
        mockGradeFind.mockReturnValueOnce(makeChain(mockGrades));
        const resPar = makeRes();
        await getChildResults({ user: { id: parentId, role: 'parent' }, query: { childId: studentInCohort } }, resPar);
        expect(resPar.statusCode).toBe(200);
        expect(resPar.body.results[0].letterGrade).toBe('B');
        expect(resPar.body.courseSummaries[0]).toMatchObject({ finalPercentage: 85, letterGrade: 'B', gradedWeightage: 50 });
    });

    it('teacher, student, and parent results portals enforce unified grading scale, Create Exam UI, and safe rendering', () => {
        const teacherHtml = fs.readFileSync(path.resolve(process.cwd(), 'public/protected/teacher/results.html'), 'utf8');
        const studentHtml = fs.readFileSync(path.resolve(process.cwd(), 'public/protected/student/results.html'), 'utf8');
        const parentHtml = fs.readFileSync(path.resolve(process.cwd(), 'public/protected/parent/results.html'), 'utf8');

        // Teacher results has Create Exam modal calling POST /api/teacher/exams with type & weightage
        expect(teacherHtml).toContain('id="createExamModal"');
        expect(teacherHtml).toContain("fetch('/api/teacher/exams'");
        expect(teacherHtml).toContain('examTypeSelect');
        expect(teacherHtml).toContain('examWeightageInput');

        // Student results shows weighted course summaries and reads r.feedback || r.comments
        expect(studentHtml).toContain('courseSummaryGrid');
        expect(studentHtml).toContain('r.feedback || r.comments');

        // Parent results has NO broken fetchResults() call, uses canonical 90/80/70/60 scale, renders weighted summaries, and escapes HTML
        expect(parentHtml).not.toContain('fetchResults()');
        expect(parentHtml).toContain('if (percentage >= 90) return \'A\';');
        expect(parentHtml).toContain('parentCourseSummaryGrid');
        expect(parentHtml).toContain('escapeHtml(');
    });
});
