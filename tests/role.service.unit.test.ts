import { jest } from '@jest/globals';
import mongoose from 'mongoose';

/**
 * Strictly isolated unit tests for RoleService.transition transaction & post-commit notification resilience.
 * NEVER connects to MongoDB.
 */

const mockStartTransaction = jest.fn<any>();
const mockCommitTransaction = jest.fn<any>().mockResolvedValue(undefined);
const mockAbortTransaction = jest.fn<any>().mockResolvedValue(undefined);
const mockEndSession = jest.fn<any>();

const mockUserFindById = jest.fn<any>();
const mockRoleLogCreate = jest.fn<any>();
const mockNotifySend = jest.fn<any>();

jest.unstable_mockModule('../schemas/models/user.model.js', () => ({
    User: { findById: mockUserFindById },
}));

jest.unstable_mockModule('../schemas/models/roleChangeLog.model.js', () => ({
    RoleChangeLog: { create: mockRoleLogCreate },
}));

jest.unstable_mockModule('../services/notification.service.js', () => ({
    NotificationService: { send: mockNotifySend },
}));

const { describe, it, expect, beforeEach, afterEach } = await import('@jest/globals');
const { RoleService } = await import('../services/role.service.js');

describe('RoleService.transition Post-Commit Resilience (Isolated Mocked Unit Tests)', () => {
    let startSessionSpy: any;

    beforeEach(() => {
        jest.clearAllMocks();
        startSessionSpy = jest.spyOn(mongoose, 'startSession').mockResolvedValue({
            startTransaction: mockStartTransaction,
            commitTransaction: mockCommitTransaction,
            abortTransaction: mockAbortTransaction,
            endSession: mockEndSession,
        } as any);
    });

    afterEach(() => {
        startSessionSpy?.mockRestore();
    });

    it('preserves committed role transition and does NOT abort or throw when post-commit notification fails', async () => {
        const userId = new mongoose.Types.ObjectId().toString();
        const saveMock = jest.fn<any>().mockResolvedValue(undefined);
        mockUserFindById.mockReturnValue({
            session: jest.fn<any>().mockResolvedValue({
                _id: userId,
                role: 'applicant',
                save: saveMock,
            }),
        });
        mockRoleLogCreate.mockResolvedValue([{ _id: 'log-1' }]);
        mockNotifySend.mockRejectedValueOnce(new Error('SMTP timeout after commit'));

        await expect(
            RoleService.transition({
                userId,
                newRole: 'student',
                trigger: 'ENROLLMENT_APPROVAL',
                reason: 'Class approved',
            })
        ).resolves.toBeUndefined();

        expect(mockCommitTransaction).toHaveBeenCalledTimes(1);
        expect(mockAbortTransaction).not.toHaveBeenCalled();
        expect(mockEndSession).toHaveBeenCalledTimes(1);
    });

    it('aborts transaction and rethrows when a pre-commit DB write fails', async () => {
        const userId = new mongoose.Types.ObjectId().toString();
        mockUserFindById.mockReturnValue({
            session: jest.fn<any>().mockResolvedValue({
                _id: userId,
                role: 'applicant',
                save: jest.fn<any>().mockRejectedValue(new Error('Write conflict')),
            }),
        });

        await expect(
            RoleService.transition({
                userId,
                newRole: 'student',
                trigger: 'ENROLLMENT_APPROVAL',
            })
        ).rejects.toThrow('Write conflict');

        expect(mockCommitTransaction).not.toHaveBeenCalled();
        expect(mockAbortTransaction).toHaveBeenCalledTimes(1);
        expect(mockEndSession).toHaveBeenCalledTimes(1);
        expect(mockNotifySend).not.toHaveBeenCalled();
    });
});
