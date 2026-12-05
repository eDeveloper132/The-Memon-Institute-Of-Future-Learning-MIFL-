import { jest } from '@jest/globals';

/**
 * Strictly isolated unit tests for Socket.IO event authorization in socket.ts.
 * NEVER connects to MongoDB or opens a real network port.
 */

const mockChatGroupExists = jest.fn<any>();
const mockCanDirectMessage = jest.fn<any>();
const mockMessageCreate = jest.fn<any>();
const mockMessageFindById = jest.fn<any>();
const mockMessageFind = jest.fn<any>();
const mockMessageUpdateMany = jest.fn<any>();

const emittedToRoom: Array<{ room: string; event: string; payload: any }> = [];
const socketEmittedToRoom: Array<{ room: string; event: string; payload: any }> = [];

let capturedConnectionHandler: ((socket: any) => void) | null = null;

class MockServer {
    sockets = { adapter: { rooms: new Map<string, Set<string>>() } };
    use(_fn: any) {
        return this;
    }
    on(event: string, handler: (socket: any) => void) {
        if (event === 'connection') capturedConnectionHandler = handler;
        return this;
    }
    to(room: string) {
        return {
            emit: (event: string, payload: any) => {
                emittedToRoom.push({ room, event, payload });
            },
        };
    }
}

jest.unstable_mockModule('socket.io', () => ({
    Server: MockServer,
}));

jest.unstable_mockModule('../schemas/models/chatGroup.model.js', () => ({
    ChatGroup: { exists: mockChatGroupExists },
}));

jest.unstable_mockModule('../schemas/models/class.model.js', () => ({
    Class: { exists: jest.fn<any>().mockResolvedValue(false) },
}));

jest.unstable_mockModule('../schemas/models/user.model.js', () => ({
    User: { exists: jest.fn<any>().mockResolvedValue(false) },
}));

jest.unstable_mockModule('../schemas/models/message.model.js', () => ({
    Message: {
        create: mockMessageCreate,
        findById: mockMessageFindById,
        find: mockMessageFind,
        updateMany: mockMessageUpdateMany,
    },
}));

jest.unstable_mockModule('../services/messaging.service.js', () => ({
    canDirectMessage: mockCanDirectMessage,
    validateAttachments: () => ({ valid: true, urls: [] }),
}));

jest.unstable_mockModule('../services/notification.service.js', () => ({
    NotificationService: {
        sendThrottledMessageAlert: jest.fn<any>().mockResolvedValue(undefined),
    },
}));

const { describe, it, expect, beforeEach } = await import('@jest/globals');
const { setupSocket } = await import('../socket.js');

function connectMockSocket(user: { id: string; role: string }) {
    const handlers = new Map<string, (...args: any[]) => any>();
    const socket = {
        id: 'sock-1',
        data: { user },
        join: jest.fn<any>(),
        on: (ev: string, fn: (...args: any[]) => any) => handlers.set(ev, fn),
        to: (room: string) => ({
            emit: (event: string, payload: any) => {
                socketEmittedToRoom.push({ room, event, payload });
            },
        }),
    };
    capturedConnectionHandler?.(socket);
    return { socket, handlers };
}

describe('Socket.IO Event Authorization (Isolated Mocked Unit Tests)', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        emittedToRoom.length = 0;
        socketEmittedToRoom.length = 0;
        capturedConnectionHandler = null;
        setupSocket({});
    });

    it('blocks typing and stopTyping events for non-member groups and unauthorized DMs', async () => {
        const { handlers } = connectMockSocket({ id: 'stu-1', role: 'student' });

        mockChatGroupExists.mockResolvedValue(false);
        await handlers.get('typing')?.({ groupId: 'grp-secret', userName: 'Student' });
        await handlers.get('stopTyping')?.({ groupId: 'grp-secret' });

        mockCanDirectMessage.mockResolvedValue(false);
        await handlers.get('typing')?.({ receiverId: 'other-stu', userName: 'Student' });
        await handlers.get('stopTyping')?.({ receiverId: 'other-stu' });

        expect(socketEmittedToRoom).toHaveLength(0);
    });

    it('blocks unauthorized group messagesRead and prevents DM readReceipt spoofing', async () => {
        const { handlers } = connectMockSocket({ id: 'stu-1', role: 'student' });

        // Non-member group read receipt -> denied
        mockChatGroupExists.mockResolvedValue(false);
        await handlers.get('messagesRead')?.({ messageIds: ['m1'], groupId: 'grp-secret' });
        expect(mockMessageUpdateMany).not.toHaveBeenCalled();
        expect(emittedToRoom).toHaveLength(0);

        // DM read receipt for messages NOT received by stu-1 -> denied (no spoofed emit to real sender)
        mockMessageFind.mockReturnValue({
            select: jest.fn<any>().mockResolvedValue([]),
        });
        await handlers.get('messagesRead')?.({ messageIds: ['foreign-msg-1'] });
        expect(mockMessageUpdateMany).not.toHaveBeenCalled();
        expect(emittedToRoom).toHaveLength(0);
    });

    it('allows admins to send group messages without silently dropping them', async () => {
        const { handlers } = connectMockSocket({ id: 'admin-1', role: 'admin' });

        mockMessageCreate.mockResolvedValue({ _id: 'msg-1', content: 'Hello group' });
        mockMessageFindById.mockReturnValue({
            populate: jest.fn<any>().mockResolvedValue({
                _id: 'msg-1',
                content: 'Hello group',
                sender: { _id: 'admin-1', name: 'Admin', role: 'admin' },
            }),
        });

        await handlers.get('sendMessage')?.({ groupId: 'grp-1', content: 'Hello group' });

        expect(mockMessageCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                sender: 'admin-1',
                group: 'grp-1',
                receiver: undefined,
                content: 'Hello group',
            })
        );
        expect(emittedToRoom).toHaveLength(1);
        expect(emittedToRoom[0]).toEqual(
            expect.objectContaining({ room: 'group:grp-1', event: 'receiveMessage' })
        );
    });
});
