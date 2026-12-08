import { afterAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';

/**
 * Strictly isolated unit tests for PHR 206 / reports/admin-portal-audit.md remediations.
 * NEVER imports connectDB or touches the live MongoDB database.
 */

const mockUserFindById = jest.fn<any>();
const mockUserFindOne = jest.fn<any>();
const mockUserFind = jest.fn<any>();
const mockUserCreate = jest.fn<any>();
const mockUserFindByIdAndUpdate = jest.fn<any>();
const mockUserFindByIdAndDelete = jest.fn<any>();
const mockUserUpdateMany = jest.fn<any>();

const mockClassFindById = jest.fn<any>();
const mockClassFind = jest.fn<any>();
const mockClassFindByIdAndUpdate = jest.fn<any>();
const mockClassFindByIdAndDelete = jest.fn<any>();
const mockClassUpdateMany = jest.fn<any>();
const mockClassExists = jest.fn<any>();

const mockCourseFindById = jest.fn<any>();
const mockCourseFind = jest.fn<any>();
const mockCourseCreate = jest.fn<any>();
const mockCourseFindByIdAndUpdate = jest.fn<any>();
const mockCourseFindByIdAndDelete = jest.fn<any>();
const mockCourseUpdateMany = jest.fn<any>();
const mockCourseExists = jest.fn<any>();

const mockDepartmentFind = jest.fn<any>();
const mockAttendanceFind = jest.fn<any>();
const mockAttendanceFindOneAndUpdate = jest.fn<any>();
const mockAttendanceExists = jest.fn<any>();
const mockAttendanceAggregate = jest.fn<any>();

const mockFeeFind = jest.fn<any>();
const mockFeeFindOne = jest.fn<any>();
const mockFeeFindById = jest.fn<any>();
const mockFeeFindOneAndUpdate = jest.fn<any>();
const mockFeeCreate = jest.fn<any>();
const mockFeeExists = jest.fn<any>();
const mockFeeAggregate = jest.fn<any>();
const mockFeeBulkWrite = jest.fn<any>();

const mockNoticeCreate = jest.fn<any>();
const mockNoticeFind = jest.fn<any>();

const mockEnrollmentUpdateMany = jest.fn<any>();
const mockEnrollmentExists = jest.fn<any>();
const mockEnrollmentFind = jest.fn<any>();

const mockAssignmentExists = jest.fn<any>();
const mockAssignmentFind = jest.fn<any>();
const mockSubmissionExists = jest.fn<any>();
const mockSubmissionCountDocuments = jest.fn<any>();
const mockSubmissionFind = jest.fn<any>();
const mockSubmissionAggregate = jest.fn<any>();

const mockExamExists = jest.fn<any>();
const mockGradeExists = jest.fn<any>();
const mockGradeFind = jest.fn<any>();
const mockQuizExists = jest.fn<any>();
const mockQuizAttemptExists = jest.fn<any>();
const mockMaterialExists = jest.fn<any>();
const mockActivityTimeExists = jest.fn<any>();
const mockDepartmentExists = jest.fn<any>();
const mockNoticeExists = jest.fn<any>();
const mockChatGroupExists = jest.fn<any>();
const mockChatGroupUpdateMany = jest.fn<any>();
const mockMessageExists = jest.fn<any>();
const mockMessageUpdateMany = jest.fn<any>();
const mockRoleChangeLogExists = jest.fn<any>();
const mockNotificationDeleteMany = jest.fn<any>();

const mockSession = {
    startTransaction: jest.fn<any>(),
    commitTransaction: jest.fn<any>().mockResolvedValue(undefined),
    abortTransaction: jest.fn<any>().mockResolvedValue(undefined),
    endSession: jest.fn<any>(),
};

const mockNotifySend = jest.fn<any>().mockResolvedValue({ notified: true, emailed: false });
const mockNotifySendToMany = jest.fn<any>().mockResolvedValue({ notifiedCount: 0, emailedCount: 0 });
const mockSendEmail = jest.fn<any>().mockResolvedValue(true);

jest.unstable_mockModule('../schemas/models/user.model.js', () => ({
    User: {
        findById: mockUserFindById,
        findOne: mockUserFindOne,
        find: mockUserFind,
        create: mockUserCreate,
        findByIdAndUpdate: mockUserFindByIdAndUpdate,
        findByIdAndDelete: mockUserFindByIdAndDelete,
        updateMany: mockUserUpdateMany,
    },
}));

jest.unstable_mockModule('../schemas/models/class.model.js', () => ({
    Class: {
        findById: mockClassFindById,
        find: mockClassFind,
        findByIdAndUpdate: mockClassFindByIdAndUpdate,
        findByIdAndDelete: mockClassFindByIdAndDelete,
        updateMany: mockClassUpdateMany,
        exists: mockClassExists,
    },
}));

jest.unstable_mockModule('../schemas/models/course.model.js', () => ({
    Course: {
        findById: mockCourseFindById,
        find: mockCourseFind,
        create: mockCourseCreate,
        findByIdAndUpdate: mockCourseFindByIdAndUpdate,
        findByIdAndDelete: mockCourseFindByIdAndDelete,
        updateMany: mockCourseUpdateMany,
        exists: mockCourseExists,
    },
}));

jest.unstable_mockModule('../schemas/models/department.model.js', () => ({
    Department: {
        find: mockDepartmentFind,
        exists: mockDepartmentExists,
        updateMany: jest.fn<any>().mockResolvedValue({}),
    },
}));

jest.unstable_mockModule('../schemas/models/attendance.model.js', () => ({
    Attendance: {
        find: mockAttendanceFind,
        findOneAndUpdate: mockAttendanceFindOneAndUpdate,
        exists: mockAttendanceExists,
        aggregate: mockAttendanceAggregate,
    },
}));

jest.unstable_mockModule('../schemas/models/fee.model.js', () => ({
    Fee: {
        find: mockFeeFind,
        findOne: mockFeeFindOne,
        findById: mockFeeFindById,
        findOneAndUpdate: mockFeeFindOneAndUpdate,
        create: mockFeeCreate,
        exists: mockFeeExists,
        aggregate: mockFeeAggregate,
        bulkWrite: mockFeeBulkWrite,
    },
}));

jest.unstable_mockModule('../schemas/models/message.model.js', () => ({
    Message: {
        find: jest.fn<any>(),
        exists: mockMessageExists,
        updateMany: mockMessageUpdateMany,
    },
}));

jest.unstable_mockModule('../schemas/models/notice.model.js', () => ({
    Notice: {
        create: mockNoticeCreate,
        find: mockNoticeFind,
        exists: mockNoticeExists,
    },
}));

jest.unstable_mockModule('../schemas/models/enrollmentRequest.model.js', () => ({
    EnrollmentRequest: {
        updateMany: mockEnrollmentUpdateMany,
        exists: mockEnrollmentExists,
        find: mockEnrollmentFind,
    },
}));

jest.unstable_mockModule('../schemas/models/assignment.model.js', () => ({
    Assignment: { exists: mockAssignmentExists, find: mockAssignmentFind },
    Submission: {
        exists: mockSubmissionExists,
        countDocuments: mockSubmissionCountDocuments,
        find: mockSubmissionFind,
        aggregate: mockSubmissionAggregate,
    },
}));

jest.unstable_mockModule('../schemas/models/exam.model.js', () => ({
    Exam: { exists: mockExamExists },
    Grade: { exists: mockGradeExists, find: mockGradeFind },
}));

jest.unstable_mockModule('../schemas/models/quiz.model.js', () => ({
    Quiz: { exists: mockQuizExists },
    QuizAttempt: { exists: mockQuizAttemptExists },
}));

jest.unstable_mockModule('../schemas/models/material.model.js', () => ({
    Material: { exists: mockMaterialExists },
}));

jest.unstable_mockModule('../schemas/models/activityTime.model.js', () => ({
    ActivityTime: { exists: mockActivityTimeExists },
}));

jest.unstable_mockModule('../schemas/models/chatGroup.model.js', () => ({
    ChatGroup: { exists: mockChatGroupExists, updateMany: mockChatGroupUpdateMany },
}));

jest.unstable_mockModule('../schemas/models/roleChangeLog.model.js', () => ({
    RoleChangeLog: { exists: mockRoleChangeLogExists },
}));

jest.unstable_mockModule('../schemas/models/notification.model.js', () => ({
    Notification: { deleteMany: mockNotificationDeleteMany },
}));

jest.unstable_mockModule('../services/role.service.js', () => ({
    RoleService: { transition: jest.fn<any>().mockResolvedValue(undefined) },
}));

jest.unstable_mockModule('../services/notification.service.js', () => ({
    NotificationService: {
        send: mockNotifySend,
        sendToMany: mockNotifySendToMany,
        notifyAdmins: jest.fn<any>().mockResolvedValue(undefined),
    },
}));

jest.unstable_mockModule('../services/mail.service.js', () => ({
    mailService: { sendMail: mockSendEmail, sendEmail: mockSendEmail },
    getPortalBaseUrl: () => 'https://mifl.example.com',
}));

jest.unstable_mockModule('../services/emailTemplates.js', () => ({
    emailTemplates: {
        verification: () => '<p>verify</p>',
        verificationEmail: () => '<p>verify</p>',
        feeVoucher: () => '<p>voucher</p>',
        feeReceipt: () => '<p>receipt</p>',
    },
}));

const { getJwtSecret, authenticate } = await import('../middlewares/auth.js');
const { signup } = await import('../controllers/auth.controller.js');
const {
    getAllUsers,
    crudClasses,
    crudCourses,
    updateClassBatches,
    deleteUser,
    manualRecordAttendance,
    getPendingFees,
    recordFeePayment,
    generateFeeVoucher,
    crudNotices,
    getEnrollmentRequests,
    getParentOversightData,
} = await import('../controllers/admin.controller.js');

function makeRes() {
    const res: any = {
        statusCode: 200,
        body: undefined,
        clearedCookies: [] as string[],
        redirectUrl: undefined as string | undefined,
        status(code: number) {
            this.statusCode = code;
            return this;
        },
        json(payload: any) {
            this.body = payload;
            return this;
        },
        clearCookie(name: string) {
            this.clearedCookies.push(name);
            return this;
        },
        cookie(name: string, val: string) {
            if (val === '') this.clearedCookies.push(name);
            return this;
        },
        redirect(url: string) {
            this.redirectUrl = url;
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
        lean: jest.fn<any>(() => Promise.resolve(result)),
        then: (resolve: any, reject: any) => Promise.resolve(result).then(resolve, reject),
    };
    return chain;
}

describe('Admin Portal Audit Remediations (Isolated Mocked Unit Tests)', () => {
    const originalJwtSecret = process.env.JWT_SECRET;
    const originalNodeEnv = process.env.NODE_ENV;

    beforeEach(() => {
        jest.clearAllMocks();
        process.env.JWT_SECRET = 'unit-test-jwt-secret-value';
        process.env.NODE_ENV = 'test';
        jest.spyOn(mongoose, 'startSession').mockResolvedValue(mockSession as any);
    });

    afterAll(() => {
        if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
        else process.env.JWT_SECRET = originalJwtSecret;
        if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
        else process.env.NODE_ENV = originalNodeEnv;
    });

    describe('P0: JWT secret fail-closed & live DB revocation in authenticate', () => {
        it('throws when JWT_SECRET is missing outside NODE_ENV=test', () => {
            delete process.env.JWT_SECRET;
            process.env.NODE_ENV = 'production';
            expect(() => getJwtSecret()).toThrow(/JWT_SECRET/i);
        });

        it('rejects suspended/inactive user immediately with 403 and clears token cookie', async () => {
            const userId = new mongoose.Types.ObjectId().toString();
            const token = jwt.sign({ id: userId, role: 'admin' }, getJwtSecret());
            mockUserFindById.mockReturnValue(makeChain({ _id: userId, role: 'admin', status: 'suspended' }));

            const req: any = {
                cookies: { token },
                headers: {},
                originalUrl: '/api/admin/users',
                accepts: () => false,
            };
            const res = makeRes();
            const next = jest.fn();

            await authenticate(req, res, next);

            expect(res.statusCode).toBe(403);
            expect(res.clearedCookies).toContain('token');
            expect(next).not.toHaveBeenCalled();
        });

        it('overwrites req.user.role from live DB record when admin is demoted', async () => {
            const userId = new mongoose.Types.ObjectId().toString();
            const token = jwt.sign({ id: userId, role: 'admin' }, getJwtSecret());
            mockUserFindById.mockReturnValue(makeChain({ _id: userId, role: 'student', status: 'active' }));

            const req: any = {
                cookies: { token },
                headers: {},
                originalUrl: '/api/admin/users',
                accepts: () => false,
            };
            const res = makeRes();
            const next = jest.fn();

            await authenticate(req, res, next);

            expect(next).toHaveBeenCalledTimes(1);
            expect(req.user.role).toBe('student');
        });

        it('returns 401 JSON for /api/* routes when token is missing even if Accept includes text/html', async () => {
            const req: any = {
                cookies: {},
                headers: { accept: 'text/html,application/json' },
                originalUrl: '/api/admin/users',
                accepts: (type: string) => type === 'html',
            };
            const res = makeRes();
            const next = jest.fn();

            await authenticate(req, res, next);

            expect(res.statusCode).toBe(401);
            expect(res.redirectUrl).toBeUndefined();
            expect(next).not.toHaveBeenCalled();
        });
    });

    describe('P0: Public signup privilege-escalation lockdown', () => {
        it('rejects admin/teacher/parent self-registration with 403 and never creates a user', async () => {
            for (const forbiddenRole of ['admin', 'teacher', 'parent']) {
                const req: any = {
                    body: {
                        name: 'Attacker',
                        email: 'attacker@example.com',
                        password: 'Password123!',
                        role: forbiddenRole,
                    },
                    headers: {},
                    protocol: 'https',
                    get: () => 'mifl.example.com',
                };
                const res = makeRes();

                await signup(req, res);

                expect(res.statusCode).toBe(403);
                expect(mockUserCreate).not.toHaveBeenCalled();
            }
        });

        it('allows public student registration and forces role="student"', async () => {
            mockUserFindOne.mockResolvedValue(null);
            mockUserCreate.mockResolvedValue({
                _id: new mongoose.Types.ObjectId(),
                name: 'New Student',
                email: 'student@example.com',
                role: 'student',
            });

            const req: any = {
                body: {
                    name: 'New Student',
                    email: 'student@example.com',
                    password: 'Password123!',
                },
                headers: {},
                protocol: 'https',
                get: () => 'mifl.example.com',
            };
            const res = makeRes();

            await signup(req, res);

            expect(res.statusCode).toBe(201);
            expect(mockUserCreate).toHaveBeenCalledWith(expect.objectContaining({ role: 'student' }));
        });
    });

    describe('P0/P1: Class metadata update vs roster reconciliation & batch one-active-class enforcement', () => {
        it('does NOT wipe students currentClass on metadata-only PATCH', async () => {
            const classId = new mongoose.Types.ObjectId().toString();
            const studentId = new mongoose.Types.ObjectId();
            mockClassFindById.mockReturnValue(makeChain({
                _id: classId,
                name: 'Grade 9-A',
                students: [studentId],
                batches: [],
            }));
            mockClassFindByIdAndUpdate.mockReturnValue(makeChain({
                _id: classId,
                name: 'Grade 9-A Updated',
                students: [studentId],
                batches: [],
            }));

            const req: any = {
                params: { id: classId },
                body: { name: 'Grade 9-A Updated', monthlyFee: 5500 },
            };
            const res = makeRes();

            await crudClasses.update(req, res);

            expect(res.statusCode).toBe(200);
            expect(mockUserUpdateMany).not.toHaveBeenCalled();
            expect(mockClassFindByIdAndUpdate).toHaveBeenCalledWith(
                classId,
                { $set: { name: 'Grade 9-A Updated', monthlyFee: 5500 } },
                { new: true, runValidators: true }
            );
        });

        it('pulls moved students out of all OTHER classes transactionally during updateClassBatches', async () => {
            const classId = new mongoose.Types.ObjectId().toString();
            const s1 = new mongoose.Types.ObjectId().toString();
            mockClassFindById.mockReturnValue(makeChain({
                _id: classId,
                students: [],
                batches: [],
            }));
            mockClassUpdateMany.mockResolvedValue({ modifiedCount: 1 });
            mockClassFindByIdAndUpdate.mockReturnValue(makeChain({
                _id: classId,
                students: [s1],
                batches: [{ name: 'Morning', students: [s1] }],
            }));
            mockUserUpdateMany.mockResolvedValue({ modifiedCount: 1 });

            const req: any = {
                params: { id: classId },
                body: { batches: [{ name: 'Morning', students: [s1] }] },
            };
            const res = makeRes();

            await updateClassBatches(req, res);

            expect(res.statusCode).toBe(200);
            expect(mockSession.startTransaction).toHaveBeenCalledTimes(1);
            expect(mockSession.commitTransaction).toHaveBeenCalledTimes(1);
            expect(mockSession.abortTransaction).not.toHaveBeenCalled();
            expect(mockSession.endSession).toHaveBeenCalledTimes(1);
            expect(mockClassUpdateMany).toHaveBeenCalledWith(
                { _id: { $ne: classId } },
                expect.objectContaining({
                    $pull: expect.objectContaining({
                        students: { $in: [s1] },
                    }),
                }),
                { session: mockSession }
            );
            expect(mockUserUpdateMany).toHaveBeenCalledWith(
                { _id: { $in: [s1] } },
                { $set: { currentClass: classId } },
                { session: mockSession }
            );
        });

        it('aborts transaction cleanly if a roster write fails mid-batch update', async () => {
            const classId = new mongoose.Types.ObjectId().toString();
            const s1 = new mongoose.Types.ObjectId().toString();
            mockClassFindById.mockReturnValue(makeChain({ _id: classId, students: [], batches: [] }));
            mockClassUpdateMany.mockResolvedValue({ modifiedCount: 1 });
            mockClassFindByIdAndUpdate.mockReturnValue(makeChain({ _id: classId, students: [s1], batches: [{ name: 'Morning', students: [s1] }] }));
            mockUserUpdateMany.mockRejectedValueOnce(new Error('Transient write conflict'));

            const req: any = {
                params: { id: classId },
                body: { batches: [{ name: 'Morning', students: [s1] }] },
            };
            const res = makeRes();

            await updateClassBatches(req, res);

            expect(res.statusCode).toBe(500);
            expect(mockSession.abortTransaction).toHaveBeenCalledTimes(1);
            expect(mockSession.commitTransaction).not.toHaveBeenCalled();
            expect(mockSession.endSession).toHaveBeenCalledTimes(1);
        });
    });

    describe('P1: Safe user archival & referential-integrity delete guards', () => {
        it('archives user instead of hard-deleting when connected attendance/fee/grade records exist', async () => {
            const adminId = new mongoose.Types.ObjectId().toString();
            const studentId = new mongoose.Types.ObjectId().toString();
            mockUserFindById.mockReturnValue(makeChain({ _id: studentId, role: 'student', name: 'Ali' }));
            mockClassUpdateMany.mockResolvedValue({});
            mockCourseUpdateMany.mockResolvedValue({});
            mockChatGroupUpdateMany.mockResolvedValue({});
            mockEnrollmentUpdateMany.mockResolvedValue({});
            mockAttendanceExists.mockReturnValue(makeChain({ _id: new mongoose.Types.ObjectId() }));
            mockFeeExists.mockReturnValue(makeChain(null));
            mockGradeExists.mockReturnValue(makeChain(null));
            mockAssignmentExists.mockReturnValue(makeChain(null));
            mockSubmissionExists.mockReturnValue(makeChain(null));
            mockQuizExists.mockReturnValue(makeChain(null));
            mockQuizAttemptExists.mockReturnValue(makeChain(null));
            mockMaterialExists.mockReturnValue(makeChain(null));
            mockActivityTimeExists.mockReturnValue(makeChain(null));
            mockEnrollmentExists.mockReturnValue(makeChain(null));
            mockClassExists.mockReturnValue(makeChain(null));
            mockCourseExists.mockReturnValue(makeChain(null));
            mockDepartmentExists.mockReturnValue(makeChain(null));
            mockNoticeExists.mockReturnValue(makeChain(null));
            mockChatGroupExists.mockReturnValue(makeChain(null));
            mockMessageExists.mockReturnValue(makeChain(null));
            mockRoleChangeLogExists.mockReturnValue(makeChain(null));
            mockUserFindByIdAndUpdate.mockResolvedValue({ _id: studentId, status: 'inactive' });

            const req: any = { params: { id: studentId }, user: { id: adminId, role: 'admin' } };
            const res = makeRes();

            await deleteUser(req, res);

            expect(res.statusCode).toBe(200);
            expect(res.body.archived).toBe(true);
            expect(mockUserFindByIdAndDelete).not.toHaveBeenCalled();
            expect(mockUserFindByIdAndUpdate).toHaveBeenCalledWith(
                studentId,
                { $set: { status: 'inactive' }, $unset: { currentClass: '' } },
                { session: mockSession }
            );
            expect(mockSession.commitTransaction).toHaveBeenCalledTimes(1);
            expect(mockSession.endSession).toHaveBeenCalledTimes(1);
        });

        it('archives user when ONLY QuizAttempt, Material, ActivityTime, EnrollmentRequest, recordedBy/processedBy/headOfDepartment/Notice/ChatGroup/Message/RoleChangeLog/Assignment/Quiz exists', async () => {
            const adminId = new mongoose.Types.ObjectId().toString();
            const userId = new mongoose.Types.ObjectId().toString();
            const resetAllFalse = () => {
                mockUserFindById.mockReturnValue(makeChain({ _id: userId, role: 'teacher', name: 'Actor User' }));
                mockClassUpdateMany.mockResolvedValue({});
                mockCourseUpdateMany.mockResolvedValue({});
                mockChatGroupUpdateMany.mockResolvedValue({});
                mockEnrollmentUpdateMany.mockResolvedValue({});
                mockAttendanceExists.mockReturnValue(makeChain(null));
                mockFeeExists.mockReturnValue(makeChain(null));
                mockGradeExists.mockReturnValue(makeChain(null));
                mockAssignmentExists.mockReturnValue(makeChain(null));
                mockSubmissionExists.mockReturnValue(makeChain(null));
                mockQuizExists.mockReturnValue(makeChain(null));
                mockQuizAttemptExists.mockReturnValue(makeChain(null));
                mockMaterialExists.mockReturnValue(makeChain(null));
                mockActivityTimeExists.mockReturnValue(makeChain(null));
                mockEnrollmentExists.mockReturnValue(makeChain(null));
                mockClassExists.mockReturnValue(makeChain(null));
                mockCourseExists.mockReturnValue(makeChain(null));
                mockDepartmentExists.mockReturnValue(makeChain(null));
                mockNoticeExists.mockReturnValue(makeChain(null));
                mockChatGroupExists.mockReturnValue(makeChain(null));
                mockMessageExists.mockReturnValue(makeChain(null));
                mockRoleChangeLogExists.mockReturnValue(makeChain(null));
                mockUserFindByIdAndUpdate.mockResolvedValue({ _id: userId, status: 'inactive' });
            };

            const refMocks = [
                mockAttendanceExists,
                mockAssignmentExists,
                mockQuizExists,
                mockQuizAttemptExists,
                mockMaterialExists,
                mockActivityTimeExists,
                mockEnrollmentExists,
                mockDepartmentExists,
                mockNoticeExists,
                mockChatGroupExists,
                mockMessageExists,
                mockRoleChangeLogExists,
            ];

            for (const mockRef of refMocks) {
                jest.clearAllMocks();
                jest.spyOn(mongoose, 'startSession').mockResolvedValue(mockSession as any);
                resetAllFalse();
                mockRef.mockReturnValue(makeChain({ _id: new mongoose.Types.ObjectId() }));

                const req: any = { params: { id: userId }, user: { id: adminId, role: 'admin' } };
                const res = makeRes();

                await deleteUser(req, res);

                expect(res.statusCode).toBe(200);
                expect(res.body.archived).toBe(true);
                expect(mockUserFindByIdAndDelete).not.toHaveBeenCalled();
            }

            // Confirm Attendance.exists checks recordedBy, EnrollmentRequest checks processedBy, and Department checks headOfDepartment
            expect(mockAttendanceExists).toHaveBeenCalledWith({ $or: [{ student: userId }, { recordedBy: userId }] });
            expect(mockEnrollmentExists).toHaveBeenCalledWith({
                $or: [{ student: userId, status: { $ne: 'pending' } }, { processedBy: userId }],
            });
            expect(mockDepartmentExists).toHaveBeenCalledWith({ headOfDepartment: userId });
        });

        it('executes ephemeral notification/readBy cleanup strictly BEFORE hard-deleting an unreferenced user inside a transaction', async () => {
            const adminId = new mongoose.Types.ObjectId().toString();
            const userId = new mongoose.Types.ObjectId().toString();
            const callOrder: string[] = [];

            mockUserFindById.mockReturnValue(makeChain({ _id: userId, role: 'student', name: 'Clean User' }));
            mockClassUpdateMany.mockResolvedValue({});
            mockCourseUpdateMany.mockResolvedValue({});
            mockChatGroupUpdateMany.mockResolvedValue({});
            mockEnrollmentUpdateMany.mockResolvedValue({});
            mockAttendanceExists.mockReturnValue(makeChain(null));
            mockFeeExists.mockReturnValue(makeChain(null));
            mockGradeExists.mockReturnValue(makeChain(null));
            mockAssignmentExists.mockReturnValue(makeChain(null));
            mockSubmissionExists.mockReturnValue(makeChain(null));
            mockQuizExists.mockReturnValue(makeChain(null));
            mockQuizAttemptExists.mockReturnValue(makeChain(null));
            mockMaterialExists.mockReturnValue(makeChain(null));
            mockActivityTimeExists.mockReturnValue(makeChain(null));
            mockEnrollmentExists.mockReturnValue(makeChain(null));
            mockClassExists.mockReturnValue(makeChain(null));
            mockCourseExists.mockReturnValue(makeChain(null));
            mockDepartmentExists.mockReturnValue(makeChain(null));
            mockNoticeExists.mockReturnValue(makeChain(null));
            mockChatGroupExists.mockReturnValue(makeChain(null));
            mockMessageExists.mockReturnValue(makeChain(null));
            mockRoleChangeLogExists.mockReturnValue(makeChain(null));

            mockNotificationDeleteMany.mockImplementation(async () => {
                callOrder.push('Notification.deleteMany');
                return { deletedCount: 2 };
            });
            mockMessageUpdateMany.mockImplementation(async () => {
                callOrder.push('Message.updateMany');
                return { modifiedCount: 1 };
            });
            mockUserFindByIdAndDelete.mockImplementation(async () => {
                callOrder.push('User.findByIdAndDelete');
                return { _id: userId };
            });

            const res = makeRes();
            await deleteUser({ params: { id: userId }, user: { id: adminId, role: 'admin' } } as any, res);

            expect(res.statusCode).toBe(200);
            expect(res.body.archived).toBe(false);
            expect(callOrder).toEqual([
                'Notification.deleteMany',
                'Message.updateMany',
                'User.findByIdAndDelete',
            ]);
            expect(mockUserFindByIdAndDelete).toHaveBeenCalledWith(userId, { session: mockSession });
            expect(mockSession.commitTransaction).toHaveBeenCalledTimes(1);
            expect(mockSession.abortTransaction).not.toHaveBeenCalled();
            expect(mockSession.endSession).toHaveBeenCalledTimes(1);
        });

        it('blocks class and course deletion with 409 Conflict and aborts transaction when linked records exist', async () => {
            const classId = new mongoose.Types.ObjectId().toString();
            const courseId = new mongoose.Types.ObjectId().toString();

            for (const mockRef of [mockMaterialExists, mockActivityTimeExists, mockEnrollmentExists, mockNoticeExists, mockChatGroupExists]) {
                jest.clearAllMocks();
                jest.spyOn(mongoose, 'startSession').mockResolvedValue(mockSession as any);
                mockClassFindById.mockReturnValue(makeChain({ _id: classId, name: 'Grade 10-A' }));
                mockAttendanceExists.mockReturnValue(makeChain(null));
                mockAssignmentExists.mockReturnValue(makeChain(null));
                mockExamExists.mockReturnValue(makeChain(null));
                mockMaterialExists.mockReturnValue(makeChain(null));
                mockActivityTimeExists.mockReturnValue(makeChain(null));
                mockEnrollmentExists.mockReturnValue(makeChain(null));
                mockNoticeExists.mockReturnValue(makeChain(null));
                mockChatGroupExists.mockReturnValue(makeChain(null));
                mockRef.mockReturnValue(makeChain({ _id: new mongoose.Types.ObjectId() }));

                const classRes = makeRes();
                await crudClasses.delete({ params: { id: classId } } as any, classRes);
                expect(classRes.statusCode).toBe(409);
                expect(mockClassFindByIdAndDelete).not.toHaveBeenCalled();
                expect(mockSession.abortTransaction).toHaveBeenCalledTimes(1);
            }

            for (const mockRef of [mockMaterialExists, mockActivityTimeExists, mockEnrollmentExists]) {
                jest.clearAllMocks();
                jest.spyOn(mongoose, 'startSession').mockResolvedValue(mockSession as any);
                mockCourseFindById.mockReturnValue(makeChain({ _id: courseId, title: 'Physics 101' }));
                mockAttendanceExists.mockReturnValue(makeChain(null));
                mockAssignmentExists.mockReturnValue(makeChain(null));
                mockExamExists.mockReturnValue(makeChain(null));
                mockQuizExists.mockReturnValue(makeChain(null));
                mockMaterialExists.mockReturnValue(makeChain(null));
                mockActivityTimeExists.mockReturnValue(makeChain(null));
                mockEnrollmentExists.mockReturnValue(makeChain(null));
                mockRef.mockReturnValue(makeChain({ _id: new mongoose.Types.ObjectId() }));

                const courseRes = makeRes();
                await crudCourses.delete({ params: { id: courseId } } as any, courseRes);
                expect(courseRes.statusCode).toBe(409);
                expect(mockCourseFindByIdAndDelete).not.toHaveBeenCalled();
                expect(mockSession.abortTransaction).toHaveBeenCalledTimes(1);
            }
        });
    });

    describe('P1: Attendance membership validation, full-collection fee aggregation & atomic voucher upserts', () => {
        it('auto-binds student currentClass and uses idempotent findOneAndUpdate upsert in manualRecordAttendance', async () => {
            const adminId = new mongoose.Types.ObjectId().toString();
            const studentId = new mongoose.Types.ObjectId().toString();
            const classId = new mongoose.Types.ObjectId().toString();

            mockUserFindById.mockReturnValue(makeChain({ _id: studentId, role: 'student', currentClass: classId }));
            mockAttendanceFindOneAndUpdate.mockResolvedValue({
                _id: new mongoose.Types.ObjectId(),
                student: studentId,
                class: classId,
                status: 'present',
            });

            const req: any = {
                user: { id: adminId, role: 'admin' },
                body: { userId: studentId, status: 'present', date: '2026-12-05' },
            };
            const res = makeRes();

            await manualRecordAttendance(req, res);

            expect(res.statusCode).toBe(201);
            expect(mockAttendanceFindOneAndUpdate).toHaveBeenCalledWith(
                expect.objectContaining({ student: studentId, class: classId }),
                expect.objectContaining({
                    $set: expect.objectContaining({ status: 'present', class: classId }),
                }),
                expect.objectContaining({ upsert: true, new: true, runValidators: true })
            );
        });

        it('rejects manualRecordAttendance for ineligible roles (parent/admin) and non-member class/course targets', async () => {
            const adminId = new mongoose.Types.ObjectId().toString();
            const parentId = new mongoose.Types.ObjectId().toString();
            const studentId = new mongoose.Types.ObjectId().toString();
            const teacherId = new mongoose.Types.ObjectId().toString();
            const classId = new mongoose.Types.ObjectId().toString();
            const courseId = new mongoose.Types.ObjectId().toString();

            // 1. Ineligible role
            mockUserFindById.mockReturnValue(makeChain({ _id: parentId, role: 'parent' }));
            const resParent = makeRes();
            await manualRecordAttendance(
                { user: { id: adminId, role: 'admin' }, body: { userId: parentId, status: 'present' } } as any,
                resParent
            );
            expect(resParent.statusCode).toBe(400);
            expect(mockAttendanceFindOneAndUpdate).not.toHaveBeenCalled();

            // 2. Student not enrolled in supplied class
            mockUserFindById.mockReturnValue(makeChain({ _id: studentId, role: 'student', currentClass: null }));
            mockClassFindById.mockReturnValue(makeChain({ _id: classId, students: [], batches: [] }));
            const resWrongClass = makeRes();
            await manualRecordAttendance(
                { user: { id: adminId, role: 'admin' }, body: { userId: studentId, classId, status: 'present' } } as any,
                resWrongClass
            );
            expect(resWrongClass.statusCode).toBe(400);
            expect(mockAttendanceFindOneAndUpdate).not.toHaveBeenCalled();

            // 3. Teacher not assigned to supplied course
            mockUserFindById.mockReturnValue(makeChain({ _id: teacherId, role: 'teacher' }));
            mockCourseFindById.mockReturnValue(makeChain({ _id: courseId, teacher: new mongoose.Types.ObjectId() }));
            const resWrongCourse = makeRes();
            await manualRecordAttendance(
                { user: { id: adminId, role: 'admin' }, body: { userId: teacherId, courseId, status: 'present' } } as any,
                resWrongCourse
            );
            expect(resWrongCourse.statusCode).toBe(400);
            expect(mockAttendanceFindOneAndUpdate).not.toHaveBeenCalled();
        });

        it('validates batch ownership and student batch membership in manualRecordAttendance', async () => {
            const adminId = new mongoose.Types.ObjectId().toString();
            const studentId = new mongoose.Types.ObjectId().toString();
            const classId = new mongoose.Types.ObjectId().toString();
            const validBatchId = new mongoose.Types.ObjectId().toString();
            const foreignBatchId = new mongoose.Types.ObjectId().toString();

            mockUserFindById.mockReturnValue(makeChain({ _id: studentId, role: 'student', currentClass: classId }));

            // 1. Batch does not belong to selected class -> 400
            mockClassFindById.mockReturnValue(makeChain({
                _id: classId,
                students: [studentId],
                batches: [{ _id: validBatchId, name: 'Morning', students: [studentId] }],
            }));
            const resForeignBatch = makeRes();
            await manualRecordAttendance(
                { user: { id: adminId, role: 'admin' }, body: { userId: studentId, classId, batchId: foreignBatchId, status: 'present' } } as any,
                resForeignBatch
            );
            expect(resForeignBatch.statusCode).toBe(400);
            expect(mockAttendanceFindOneAndUpdate).not.toHaveBeenCalled();

            // 2. Batch belongs to class, but student is NOT in that batch -> 400
            mockClassFindById.mockReturnValue(makeChain({
                _id: classId,
                students: [studentId],
                batches: [{ _id: validBatchId, name: 'Evening', students: [new mongoose.Types.ObjectId()] }],
            }));
            const resNotInBatch = makeRes();
            await manualRecordAttendance(
                { user: { id: adminId, role: 'admin' }, body: { userId: studentId, classId, batchId: validBatchId, status: 'present' } } as any,
                resNotInBatch
            );
            expect(resNotInBatch.statusCode).toBe(400);
            expect(mockAttendanceFindOneAndUpdate).not.toHaveBeenCalled();

            // 3. Batch belongs to class AND student IS in that batch -> 201
            mockClassFindById.mockReturnValue(makeChain({
                _id: classId,
                students: [studentId],
                batches: [{ _id: validBatchId, name: 'Morning', students: [studentId] }],
            }));
            mockAttendanceFindOneAndUpdate.mockResolvedValue({ _id: new mongoose.Types.ObjectId(), status: 'present' });
            const resValidBatch = makeRes();
            await manualRecordAttendance(
                { user: { id: adminId, role: 'admin' }, body: { userId: studentId, classId, batchId: validBatchId, status: 'present' } } as any,
                resValidBatch
            );
            expect(resValidBatch.statusCode).toBe(201);
            expect(mockAttendanceFindOneAndUpdate).toHaveBeenCalledWith(
                expect.objectContaining({ student: studentId, class: classId, batch: validBatchId }),
                expect.any(Object),
                expect.objectContaining({ upsert: true })
            );
        });

        it('computes getPendingFees remaining-balance totals and flags legacy unrecorded partial balances', async () => {
            mockFeeFind.mockReturnValue(makeChain([{ _id: 'f1', amount: 1000, status: 'unpaid' }]));
            mockFeeAggregate
                .mockResolvedValueOnce([{
                    totalPending: 92000,
                    totalFaceAmount: 95000,
                    totalOverdue: 25000,
                    overdueCount: 4,
                    unpaidCount: 15,
                    partiallyPaidCount: 2,
                    partiallyPaidFaceTotal: 8000,
                    partiallyPaidRecordedPaidTotal: 3000,
                    partiallyPaidUnrecordedCount: 1,
                    totalCount: 17,
                }])
                .mockResolvedValueOnce([{ total: 42000, count: 8 }]);

            const res = makeRes();
            await getPendingFees({ query: { limit: '1' } } as any, res);

            expect(res.statusCode).toBe(200);
            expect(res.body.pending).toHaveLength(1);
            expect(res.body.summary).toMatchObject({
                totalPending: 92000,
                totalFaceAmount: 95000,
                totalOverdue: 25000,
                overdueCount: 4,
                collectedThisMonth: 42000,
                partiallyPaidRecordedPaidTotal: 3000,
                partiallyPaidUnrecordedCount: 1,
                hasEstimatedPartialBalances: true,
                totalPendingCount: 17,
                truncated: true,
            });
        });

        it('accumulates repeated partial installments, rejects overpayment, and emits accurate partial/final receipts', async () => {
            const feeId = new mongoose.Types.ObjectId().toString();
            const studentId = new mongoose.Types.ObjectId();
            const parentId = new mongoose.Types.ObjectId();

            // 1. First partial installment (2000 of 5000) -> partially_paid, remaining 3000, receipt reports partially_paid
            mockFeeFindById.mockReturnValue(makeChain({ _id: feeId, status: 'unpaid', amount: 5000, paidAmount: 0 }));
            mockFeeFindOneAndUpdate.mockReturnValue(makeChain({
                _id: feeId,
                student: { _id: studentId, name: 'Sara', parent: parentId },
                type: 'Tuition',
                amount: 5000,
                paidAmount: 2000,
                status: 'partially_paid',
                paymentMethod: 'cash',
            }));
            const resFirst = makeRes();
            await recordFeePayment(
                { params: { id: feeId }, body: { paymentAmount: 2000, paymentMethod: 'cash' }, headers: {}, protocol: 'https', get: () => 'mifl.example.com' } as any,
                resFirst
            );
            expect(resFirst.statusCode).toBe(200);
            expect(resFirst.body).toMatchObject({ paymentRecorded: 2000, cumulativePaid: 2000, remainingBalance: 3000 });
            expect(mockNotifySend).toHaveBeenCalledWith(expect.objectContaining({
                recipient: studentId,
                title: 'Partial Fee Payment Receipt',
                data: expect.objectContaining({
                    status: 'partially_paid',
                    amount: 2000,
                    totalAmount: 5000,
                    cumulativePaid: 2000,
                    remainingBalance: 3000,
                }),
            }));
            expect(mockNotifySend).toHaveBeenCalledWith(expect.objectContaining({
                recipient: parentId,
                title: 'Partial Fee Payment Receipt — Sara',
                data: expect.objectContaining({
                    status: 'partially_paid',
                    amount: 2000,
                    remainingBalance: 3000,
                }),
            }));

            // 2. Second installment exceeding remaining 3000 -> 400 (cannot overpay)
            jest.clearAllMocks();
            mockFeeFindById.mockReturnValue(makeChain({ _id: feeId, status: 'partially_paid', amount: 5000, paidAmount: 2000 }));
            const resOver = makeRes();
            await recordFeePayment({ params: { id: feeId }, body: { paymentAmount: 3500 } } as any, resOver);
            expect(resOver.statusCode).toBe(400);
            expect(mockFeeFindOneAndUpdate).not.toHaveBeenCalled();

            // 3. Second valid installment (1500 when alreadyPaid = 2000) -> accumulates to 3500 (never decreases!)
            jest.clearAllMocks();
            mockFeeFindById.mockReturnValue(makeChain({ _id: feeId, status: 'partially_paid', amount: 5000, paidAmount: 2000 }));
            mockFeeFindOneAndUpdate.mockReturnValue(makeChain({
                _id: feeId,
                student: { _id: studentId, name: 'Sara', parent: null },
                type: 'Tuition',
                amount: 5000,
                paidAmount: 3500,
                status: 'partially_paid',
                paymentMethod: 'online',
            }));
            const resSecond = makeRes();
            await recordFeePayment(
                { params: { id: feeId }, body: { paymentAmount: 1500, paymentMethod: 'online' }, headers: {}, protocol: 'https', get: () => 'mifl.example.com' } as any,
                resSecond
            );
            expect(resSecond.statusCode).toBe(200);
            expect(resSecond.body).toMatchObject({ paymentRecorded: 1500, cumulativePaid: 3500, remainingBalance: 1500 });
            expect(mockFeeFindOneAndUpdate).toHaveBeenCalledWith(
                { _id: feeId, status: { $ne: 'paid' }, paidAmount: 2000 },
                { $set: expect.objectContaining({ status: 'partially_paid', paidAmount: 3500 }) },
                { new: true, runValidators: true }
            );

            // 4. Final installment (1500 when alreadyPaid = 3500) -> settles to paid (5000, remaining 0)
            jest.clearAllMocks();
            mockFeeFindById.mockReturnValue(makeChain({ _id: feeId, status: 'partially_paid', amount: 5000, paidAmount: 3500 }));
            mockFeeFindOneAndUpdate.mockReturnValue(makeChain({
                _id: feeId,
                student: { _id: studentId, name: 'Sara', parent: null },
                type: 'Tuition',
                amount: 5000,
                paidAmount: 5000,
                status: 'paid',
                paidDate: new Date(),
                paymentMethod: 'card',
            }));
            const resFinal = makeRes();
            await recordFeePayment(
                { params: { id: feeId }, body: { paymentAmount: 1500, paymentMethod: 'card' }, headers: {}, protocol: 'https', get: () => 'mifl.example.com' } as any,
                resFinal
            );
            expect(resFinal.statusCode).toBe(200);
            expect(resFinal.body).toMatchObject({ paymentRecorded: 1500, cumulativePaid: 5000, remainingBalance: 0 });
            expect(mockNotifySend).toHaveBeenCalledWith(expect.objectContaining({
                title: 'Fee Payment Receipt',
                data: expect.objectContaining({
                    status: 'paid',
                    amount: 1500,
                    cumulativePaid: 5000,
                    remainingBalance: 0,
                }),
            }));

            // 5. Concurrent installment race (paidAmount changed before update) -> 409 Conflict with zero notifications
            jest.clearAllMocks();
            mockFeeFindById.mockReturnValue(makeChain({ _id: feeId, status: 'partially_paid', amount: 5000, paidAmount: 2000 }));
            mockFeeFindOneAndUpdate.mockReturnValue(makeChain(null));
            const resRace = makeRes();
            await recordFeePayment({ params: { id: feeId }, body: { paymentAmount: 1000 } } as any, resRace);
            expect(resRace.statusCode).toBe(409);
            expect(mockNotifySend).not.toHaveBeenCalled();
        });

        it('returns 409 Conflict when recording payment on an already-paid voucher', async () => {
            const feeId = new mongoose.Types.ObjectId().toString();
            mockFeeFindOneAndUpdate.mockReturnValue(makeChain(null));
            mockFeeFindById.mockReturnValue(makeChain({ _id: feeId, status: 'paid' }));

            const req: any = { params: { id: feeId }, body: { paymentMethod: 'cash' } };
            const res = makeRes();

            await recordFeePayment(req, res);

            expect(res.statusCode).toBe(409);
            expect(mockNotifySend).not.toHaveBeenCalled();
        });

        it('rejects duplicate same-month single-student fee voucher via atomic $setOnInsert upsert (409)', async () => {
            const studentId = new mongoose.Types.ObjectId().toString();
            mockUserFindById.mockReturnValue(makeChain({ _id: studentId, name: 'Sara', role: 'student', status: 'active' }));
            mockFeeFindOneAndUpdate.mockResolvedValue({
                value: { _id: new mongoose.Types.ObjectId(), student: studentId, type: 'Tuition' },
                lastErrorObject: { updatedExisting: true },
            });

            const req: any = {
                body: {
                    studentId,
                    type: 'Tuition',
                    amount: 5000,
                    dueDate: '2026-12-15',
                },
                headers: {},
                protocol: 'https',
                get: () => 'mifl.example.com',
            };
            const res = makeRes();

            await generateFeeVoucher(req, res);

            expect(res.statusCode).toBe(409);
            expect(mockFeeCreate).not.toHaveBeenCalled();
            expect(mockNotifySend).not.toHaveBeenCalled();
        });

        it('uses atomic bulkWrite updateOne $setOnInsert upserts and notifies only newly billed students', async () => {
            const s1 = { _id: new mongoose.Types.ObjectId(), name: 'New Student', parent: null };
            const s2 = { _id: new mongoose.Types.ObjectId(), name: 'Already Billed', parent: null };
            mockUserFind.mockReturnValue(makeChain([s1, s2]));
            mockFeeBulkWrite.mockResolvedValue({
                upsertedCount: 1,
                upsertedIds: { 0: new mongoose.Types.ObjectId() },
            });

            const req: any = {
                body: { type: 'Tuition', amount: 3000, dueDate: '2026-12-20' },
                headers: {},
                protocol: 'https',
                get: () => 'mifl.example.com',
            };
            const res = makeRes();

            await generateFeeVoucher(req, res);

            expect(res.statusCode).toBe(201);
            expect(res.body.createdCount).toBe(1);
            expect(res.body.skippedCount).toBe(1);
            expect(mockFeeBulkWrite).toHaveBeenCalledWith(
                expect.arrayContaining([
                    expect.objectContaining({
                        updateOne: expect.objectContaining({ upsert: true }),
                    }),
                ]),
                { ordered: false }
            );
            expect(mockNotifySendToMany).toHaveBeenCalledWith(
                expect.objectContaining({ recipientIds: [s1._id] })
            );
        });
    });

    describe('P2: Bounded list queries, notice validation, oversight batching & shared showToast XSS protection', () => {
        it('applies bounded limits to crudClasses.getAll and getEnrollmentRequests', async () => {
            const classChain = makeChain([]);
            const reqChain = makeChain([]);
            mockClassFind.mockReturnValue(classChain);
            mockEnrollmentFind.mockReturnValue(reqChain);

            const classRes = makeRes();
            await crudClasses.getAll({ query: { limit: '50' } } as any, classRes);
            expect(classRes.statusCode).toBe(200);
            expect(classChain.limit).toHaveBeenCalledWith(50);

            const enrollRes = makeRes();
            await getEnrollmentRequests({ query: { limit: '9999' } } as any, enrollRes);
            expect(enrollRes.statusCode).toBe(200);
            expect(reqChain.limit).toHaveBeenCalledWith(500);
        });

        it('renders HTML metacharacters in showToast via textContent without innerHTML injection', async () => {
            // Minimal DOM stub to test public/components/ui-components.ts showToast in Node
            const makeEl = (tag: string) => {
                const el: any = {
                    tagName: tag.toUpperCase(),
                    className: '',
                    id: '',
                    type: '',
                    children: [] as any[],
                    attributes: {} as Record<string, string>,
                    _textContent: '',
                    _innerHTMLSet: false,
                    classList: {
                        add: jest.fn(),
                        remove: jest.fn(),
                    },
                    setAttribute(k: string, v: string) { this.attributes[k] = v; },
                    appendChild(child: any) { this.children.push(child); return child; },
                    addEventListener: jest.fn(),
                    remove: jest.fn(),
                    get textContent() { return this._textContent; },
                    set textContent(v: string) { this._textContent = v; },
                    get innerHTML() { return ''; },
                    set innerHTML(_v: string) { this._innerHTMLSet = true; },
                };
                return el;
            };

            const toastContainer = makeEl('ui-toast-container');
            toastContainer.id = 'toast-container';

            const prevGlobals = {
                window: (globalThis as any).window,
                document: (globalThis as any).document,
                HTMLElement: (globalThis as any).HTMLElement,
                customElements: (globalThis as any).customElements,
            };

            (globalThis as any).HTMLElement = class {};
            (globalThis as any).customElements = { get: () => true, define: jest.fn() };
            (globalThis as any).window = {};
            (globalThis as any).document = {
                getElementById: (id: string) => (id === 'toast-container' ? toastContainer : null),
                createElement: (tag: string) => makeEl(tag),
                body: makeEl('body'),
            };

            jest.useFakeTimers();
            try {
                const { showToast } = await import('../public/components/ui-components.js');
                const xssLoginName = '<img src=x onerror="alert(1)">';
                showToast(`Welcome back, ${xssLoginName}!`, 'success');

                expect(toastContainer.children).toHaveLength(1);
                const toastEl = toastContainer.children[0];
                expect(toastEl._innerHTMLSet).toBe(false);
                const spanEl = toastEl.children.find((c: any) => c.tagName === 'SPAN');
                expect(spanEl).toBeDefined();
                expect(spanEl._innerHTMLSet).toBe(false);
                expect(spanEl.textContent).toBe(`Welcome back, ${xssLoginName}!`);
            } finally {
                jest.clearAllTimers();
                jest.useRealTimers();
                (globalThis as any).window = prevGlobals.window;
                (globalThis as any).document = prevGlobals.document;
                (globalThis as any).HTMLElement = prevGlobals.HTMLElement;
                (globalThis as any).customElements = prevGlobals.customElements;
            }
        });

        it('rejects mutually exclusive audience containing "all" plus specific roles', async () => {
            const req: any = {
                user: { id: new mongoose.Types.ObjectId().toString() },
                body: {
                    title: 'Holiday',
                    content: 'Closed tomorrow',
                    audience: ['all', 'students'],
                },
            };
            const res = makeRes();

            await crudNotices.create(req, res);

            expect(res.statusCode).toBe(400);
            expect(mockNoticeCreate).not.toHaveBeenCalled();
        });

        it('batches parent oversight child queries and returns "N/A" when 0 attendance records exist', async () => {
            const parentId = new mongoose.Types.ObjectId().toString();
            const child1 = { _id: new mongoose.Types.ObjectId(), name: 'Child 1', role: 'student' };
            const child2 = { _id: new mongoose.Types.ObjectId(), name: 'Child 2', role: 'student' };

            mockUserFindById.mockReturnValue(makeChain({ _id: parentId, name: 'Parent One', role: 'parent' }));
            mockUserFind.mockReturnValue(makeChain([child1, child2]));
            mockAttendanceFind.mockReturnValue(makeChain([
                { student: child1._id, status: 'present' },
            ]));
            mockGradeFind.mockReturnValue(makeChain([
                { student: child1._id, obtainedMarks: 90, exam: { maxMarks: 100 } },
            ]));

            const req: any = { params: { id: parentId } };
            const res = makeRes();

            await getParentOversightData(req, res);

            expect(res.statusCode).toBe(200);
            expect(mockAttendanceFind).toHaveBeenCalledTimes(1);
            expect(mockGradeFind).toHaveBeenCalledTimes(1);
            expect(res.body.children[0].summary.attendance).toBe('100%');
            expect(res.body.children[1].summary.attendance).toBe('N/A');
        });

        it('enriches student directory with classBatchName, enrolledCourses, pendingRequests, feeSummary, and attendanceSummary only when details=true', async () => {
            const studentId = new mongoose.Types.ObjectId();
            const classId = new mongoose.Types.ObjectId();
            const courseId = new mongoose.Types.ObjectId();
            const batchId = new mongoose.Types.ObjectId();
            const reqId = new mongoose.Types.ObjectId();

            const studentDoc = {
                _id: studentId,
                name: 'Bilal Ahmed',
                email: 'bilal@example.com',
                role: 'student',
                status: 'active',
                phoneNumber: '0300-1234567',
                currentClass: { _id: classId, name: 'Grade 10', gradeLevel: '10' },
                parent: { _id: new mongoose.Types.ObjectId(), name: 'Ahmed Ali', email: 'ahmed@example.com', phoneNumber: '0300-7654321' },
                toObject() {
                    return {
                        _id: this._id,
                        name: this.name,
                        email: this.email,
                        role: this.role,
                        status: this.status,
                        phoneNumber: this.phoneNumber,
                        currentClass: this.currentClass,
                        parent: this.parent,
                    };
                },
            };

            // 1. Default lightweight call (no details=true) skips extra batched queries
            mockUserFind.mockReturnValueOnce(makeChain([studentDoc]));
            const resBasic = makeRes();
            await getAllUsers({ query: { role: 'student' } } as any, resBasic);
            expect(resBasic.statusCode).toBe(200);
            expect(resBasic.body.users).toHaveLength(1);
            expect(mockCourseFind).not.toHaveBeenCalled();
            expect(mockFeeAggregate).not.toHaveBeenCalled();
            expect(mockAttendanceAggregate).not.toHaveBeenCalled();

            // 2. Enriched details=true call batches class batch, course batches, pending requests, fees, and attendance
            mockUserFind.mockReturnValueOnce(makeChain([studentDoc]));
            mockClassFind.mockReturnValueOnce(makeChain([
                { _id: classId, batches: [{ _id: new mongoose.Types.ObjectId(), name: 'Morning Section', students: [studentId] }] },
            ]));
            mockCourseFind.mockReturnValueOnce(makeChain([
                {
                    _id: courseId,
                    title: 'Web Development',
                    code: 'WEB101',
                    enrolledStudents: [studentId],
                    batches: [{ _id: batchId, name: 'Batch A', students: [studentId] }],
                },
            ]));
            mockEnrollmentFind.mockReturnValueOnce(makeChain([
                {
                    _id: reqId,
                    student: studentId,
                    targetType: 'Course',
                    targetId: { _id: new mongoose.Types.ObjectId(), title: 'AI Basics' },
                    batchName: 'Weekend Batch',
                    createdAt: new Date('2026-12-01T00:00:00Z'),
                },
            ]));
            mockFeeAggregate.mockResolvedValueOnce([
                { _id: studentId, totalVouchers: 2, unpaidCount: 1, overdueCount: 1, totalDue: 3500 },
            ]);
            mockAttendanceAggregate.mockResolvedValueOnce([
                { _id: studentId, total: 10, present: 8, absent: 1, late: 1, excused: 0 },
            ]);

            const resDetailed = makeRes();
            await getAllUsers({ query: { role: 'student', details: 'true' } } as any, resDetailed);

            expect(resDetailed.statusCode).toBe(200);
            expect(resDetailed.body.users).toHaveLength(1);
            expect(resDetailed.body.users[0]).toMatchObject({
                name: 'Bilal Ahmed',
                classBatchName: 'Morning Section',
                enrolledCourses: [
                    { _id: String(courseId), title: 'Web Development', code: 'WEB101', batchId: String(batchId), batchName: 'Batch A' },
                ],
                pendingRequests: [
                    { _id: String(reqId), targetType: 'Course', targetName: 'AI Basics', batchName: 'Weekend Batch' },
                ],
                feeSummary: { totalVouchers: 2, unpaidCount: 1, overdueCount: 1, totalDue: 3500 },
                attendanceSummary: { total: 10, present: 8, absent: 1, late: 1, excused: 0, percentage: 80 },
            });
        });

        it('enriches teacher directory with assignedClasses, assignedCourses, headedDepartments, grading workload, and attendance only when details=true', async () => {
            const teacherId = new mongoose.Types.ObjectId();
            const deptId = new mongoose.Types.ObjectId();
            const classId = new mongoose.Types.ObjectId();
            const courseId = new mongoose.Types.ObjectId();
            const assignId = new mongoose.Types.ObjectId();
            const stu1 = new mongoose.Types.ObjectId();
            const stu2 = new mongoose.Types.ObjectId();

            const teacherDoc = {
                _id: teacherId,
                name: 'Dr. Hina Tariq',
                email: 'hina@example.com',
                role: 'teacher',
                status: 'active',
                designation: 'Associate Professor',
                department: { _id: deptId, name: 'Computer Science', code: 'CS' },
                toObject() {
                    return {
                        _id: this._id,
                        name: this.name,
                        email: this.email,
                        role: this.role,
                        status: this.status,
                        designation: this.designation,
                        department: this.department,
                    };
                },
            };

            // 1. Default lightweight call skips extra batched queries
            mockUserFind.mockReturnValueOnce(makeChain([teacherDoc]));
            const resBasic = makeRes();
            await getAllUsers({ query: { role: 'teacher' } } as any, resBasic);
            expect(resBasic.statusCode).toBe(200);
            expect(resBasic.body.users).toHaveLength(1);
            expect(mockCourseFind).not.toHaveBeenCalled();
            expect(mockAttendanceAggregate).not.toHaveBeenCalled();

            // 2. Enriched details=true call batches classes, courses, HOD departments, assignments/grading, and attendance
            mockUserFind.mockReturnValueOnce(makeChain([teacherDoc]));
            mockClassFind.mockReturnValueOnce(makeChain([
                {
                    _id: classId,
                    name: 'Grade 10',
                    section: 'A',
                    gradeLevel: '10',
                    classTeacher: teacherId,
                    students: [stu1],
                    batches: [{ name: 'Morning', students: [stu1] }],
                    classCurriculumSections: [{ title: 'Term 1', modules: [{ title: 'Mod 1' }, { title: 'Mod 2' }] }],
                    classCurriculumLocked: false,
                },
            ]));
            mockCourseFind.mockReturnValueOnce(makeChain([
                {
                    _id: courseId,
                    title: 'Data Structures',
                    code: 'CS201',
                    teacher: teacherId,
                    enrolledStudents: [stu1, stu2],
                    batches: [{ name: 'Batch A', students: [stu1, stu2] }],
                    curriculumSections: [{ title: 'Trees', modules: [{ title: 'BST' }] }],
                    curriculumLocked: true,
                },
            ]));
            mockDepartmentFind.mockReturnValueOnce(makeChain([
                { _id: deptId, name: 'Computer Science', code: 'CS', headOfDepartment: teacherId },
            ]));
            mockAssignmentFind.mockReturnValueOnce(makeChain([
                { _id: assignId, teacher: teacherId },
            ]));
            mockAttendanceAggregate.mockResolvedValueOnce([
                { _id: teacherId, total: 20, present: 19, absent: 0, late: 1, excused: 0 },
            ]);
            mockSubmissionAggregate.mockResolvedValueOnce([
                { _id: assignId, count: 4 },
            ]);

            const resDetailed = makeRes();
            await getAllUsers({ query: { role: 'teacher', details: 'true' } } as any, resDetailed);

            expect(resDetailed.statusCode).toBe(200);
            expect(resDetailed.body.users).toHaveLength(1);
            expect(resDetailed.body.users[0]).toMatchObject({
                name: 'Dr. Hina Tariq',
                assignedClasses: [
                    { _id: String(classId), name: 'Grade 10', studentCount: 1, batchNames: ['Morning'], curriculumModulesCount: 2, curriculumLocked: false },
                ],
                assignedCourses: [
                    { _id: String(courseId), title: 'Data Structures', code: 'CS201', studentCount: 2, batchNames: ['Batch A'], curriculumModulesCount: 1, curriculumLocked: true },
                ],
                headedDepartments: [
                    { _id: String(deptId), name: 'Computer Science', code: 'CS' },
                ],
                assignmentsCount: 1,
                pendingGradingCount: 4,
                totalStudentsReached: 2,
                attendanceSummary: { total: 20, present: 19, absent: 0, late: 1, excused: 0, percentage: 95 },
            });
        });

        it('builds XSS-safe printable HTML and extracts clean table rows without Actions column or placeholder rows', async () => {
            const prevGlobals = {
                window: (globalThis as any).window,
                document: (globalThis as any).document,
                HTMLElement: (globalThis as any).HTMLElement,
                customElements: (globalThis as any).customElements,
            };

            (globalThis as any).HTMLElement = class {};
            (globalThis as any).customElements = { get: () => true, define: jest.fn() };
            (globalThis as any).window = {};
            (globalThis as any).document = {
                getElementById: () => null,
                createElement: () => ({}),
                body: {},
            };

            try {
                const { buildPrintableTableHtml, extractTablePrintData } = await import('../public/components/ui-components.js');

                // 1. Printable HTML escapes XSS payloads in title, headers, cells, and metadata
                const html = buildPrintableTableHtml(
                    'Student <script>alert(1)</script> Directory',
                    ['Name', 'Course & Batch'],
                    [['Aisha\n<b>ID: 101</b>', 'Web Dev — Morning']],
                    ['Search: "<img onerror=1>"']
                );
                expect(html).not.toContain('<script>alert(1)</script>');
                expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
                expect(html).toContain('&lt;b&gt;ID: 101&lt;/b&gt;');
                expect(html).toContain('Aisha<br>&lt;b&gt;ID: 101&lt;/b&gt;');
                expect(html).toContain('Course &amp; Batch');
                expect(html).toContain('Records: 1');
                expect(html).toContain('@page');

                // 2. Standard <table> extraction strips Actions column and skips colspan placeholder row
                const makeCell = (text: string, attrs: Record<string, string> = {}) => {
                    const cell: any = {
                        textContent: text,
                        innerText: text,
                        hasAttribute: (k: string) => k in attrs,
                        getAttribute: (k: string) => attrs[k] ?? null,
                        querySelectorAll: () => [],
                        cloneNode: () => cell,
                    };
                    return cell;
                };
                const makeRow = (cells: any[]) => ({
                    classList: { contains: () => false },
                    querySelectorAll: () => cells,
                });

                const fakeTable: any = {
                    hasAttribute: () => false,
                    querySelectorAll: (sel: string) => {
                        if (sel === 'thead th') {
                            return [makeCell('Student'), makeCell('Status'), makeCell('Actions')];
                        }
                        if (sel === 'tbody tr') {
                            return [
                                makeRow([makeCell('No matching records', { colspan: '3' })]),
                                makeRow([makeCell('Bilal Ahmed'), makeCell('Active'), makeCell('Edit Delete')]),
                            ];
                        }
                        return [];
                    },
                };

                const extractedTable = extractTablePrintData(fakeTable);
                expect(extractedTable).toEqual({
                    headers: ['Student', 'Status'],
                    rows: [['Bilal Ahmed', 'Active']],
                });

                // 3. [data-printable-table] extraction (attendance log tables)
                const fakeLogContainer: any = {
                    hasAttribute: (k: string) => k === 'data-printable-table',
                    getAttribute: (k: string) =>
                        k === 'data-print-columns' ? 'Student, ID, Status' : 'Student Attendance Log',
                    querySelectorAll: (sel: string) => {
                        if (sel === '[data-print-row]') {
                            return [
                                {
                                    querySelectorAll: () => [
                                        makeCell('Zara Khan'),
                                        makeCell('ID: 441', { 'data-print-value': '441' }),
                                        makeCell('present'),
                                    ],
                                },
                            ];
                        }
                        return [];
                    },
                };

                const extractedLog = extractTablePrintData(fakeLogContainer);
                expect(extractedLog).toEqual({
                    headers: ['Student', 'ID', 'Status'],
                    rows: [['Zara Khan', '441', 'present']],
                });
            } finally {
                (globalThis as any).window = prevGlobals.window;
                (globalThis as any).document = prevGlobals.document;
                (globalThis as any).HTMLElement = prevGlobals.HTMLElement;
                (globalThis as any).customElements = prevGlobals.customElements;
            }
        });

        it('computes exact Priority+ visible navbar link counts across laptop and desktop widths', async () => {
            const prevGlobals = {
                window: (globalThis as any).window,
                document: (globalThis as any).document,
                HTMLElement: (globalThis as any).HTMLElement,
                customElements: (globalThis as any).customElements,
            };

            (globalThis as any).HTMLElement = class {};
            (globalThis as any).customElements = { get: () => true, define: jest.fn() };
            (globalThis as any).window = {};
            (globalThis as any).document = {
                getElementById: () => null,
                createElement: () => ({}),
                body: {},
            };

            try {
                const { computeVisibleNavLinkCount } = await import('../public/components/ui-components.js');
                const adminLinkWidths = [110, 90, 100, 95, 100, 120, 95, 95, 110, 140, 155, 75, 105]; // 13 admin links

                // Wide desktop (1500px nav container): all 13 links fit inline (no More dropdown needed)
                expect(computeVisibleNavLinkCount(1500, adminLinkWidths, 92, 4)).toBe(13);

                // Standard laptop (820px nav container): reserves More button (92 + 4 = 96px -> 724px available)
                // 110 + 4+90 + 4+100 + 4+95 + 4+100 + 4+120 + 4+95 = 734 (>724) -> first 6 links fit (635px <= 724px)
                expect(computeVisibleNavLinkCount(820, adminLinkWidths, 92, 4)).toBe(6);

                // Compact laptop (600px nav container): 504px available -> 110+94+104+99 = 407px -> 4 links fit
                expect(computeVisibleNavLinkCount(600, adminLinkWidths, 92, 4)).toBe(4);

                // Edge cases: empty links or non-positive width -> 0
                expect(computeVisibleNavLinkCount(0, adminLinkWidths, 92, 4)).toBe(0);
                expect(computeVisibleNavLinkCount(1200, [], 92, 4)).toBe(0);
            } finally {
                (globalThis as any).window = prevGlobals.window;
                (globalThis as any).document = prevGlobals.document;
                (globalThis as any).HTMLElement = prevGlobals.HTMLElement;
                (globalThis as any).customElements = prevGlobals.customElements;
            }
        });

        it('validates course startDate and endDate on crudCourses.create and crudCourses.update', async () => {
            const courseId = new mongoose.Types.ObjectId().toString();
            const teacherId = new mongoose.Types.ObjectId();

            // 1. Create rejects endDate earlier than startDate -> 400
            const resBadCreate = makeRes();
            await crudCourses.create({
                body: { title: 'Physics', code: 'PHY101', startDate: '2026-12-20', endDate: '2026-12-10' },
            } as any, resBadCreate);
            expect(resBadCreate.statusCode).toBe(400);
            expect(mockCourseCreate).not.toHaveBeenCalled();

            // 2. Create persists valid startDate and endDate -> 201
            mockCourseCreate.mockResolvedValueOnce({
                _id: courseId,
                title: 'Physics',
                code: 'PHY101',
                teacher: teacherId,
                startDate: new Date('2026-12-15T00:00:00.000Z'),
                endDate: new Date('2027-01-15T00:00:00.000Z'),
            });
            const resGoodCreate = makeRes();
            await crudCourses.create({
                body: { title: 'Physics', code: 'PHY101', teacher: teacherId, startDate: '2026-12-15', endDate: '2027-01-15' },
                headers: {},
                protocol: 'https',
                get: () => 'mifl.example.com',
            } as any, resGoodCreate);
            expect(resGoodCreate.statusCode).toBe(201);
            expect(mockCourseCreate).toHaveBeenCalledWith(expect.objectContaining({
                startDate: new Date('2026-12-15T00:00:00.000Z'),
                endDate: new Date('2027-01-15T00:00:00.000Z'),
            }));

            // 3. Update rejects endDate earlier than existing startDate -> 400
            mockCourseFindById.mockReturnValueOnce(makeChain({
                _id: courseId,
                title: 'Physics',
                teacher: teacherId,
                startDate: new Date('2026-12-15T00:00:00.000Z'),
                endDate: new Date('2027-01-15T00:00:00.000Z'),
            }));
            const resBadUpdate = makeRes();
            await crudCourses.update({
                params: { id: courseId },
                body: { endDate: '2026-12-01' },
            } as any, resBadUpdate);
            expect(resBadUpdate.statusCode).toBe(400);
            expect(mockCourseFindByIdAndUpdate).not.toHaveBeenCalled();

            // 4. Create rejects invalid scheduleDays -> 400
            const resBadDays = makeRes();
            await crudCourses.create({
                body: { title: 'Physics', code: 'PHY102', scheduleDays: 'MonTue' },
            } as any, resBadDays);
            expect(resBadDays.statusCode).toBe(400);
        });
    });
});
