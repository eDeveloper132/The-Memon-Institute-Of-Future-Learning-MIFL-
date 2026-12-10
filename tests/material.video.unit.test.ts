import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import mongoose from 'mongoose';
import fs from 'fs';
import path from 'path';

/**
 * Strictly isolated unit tests for Teacher Inventory Recorded Video Uploads
 * and Student Stream-Only (No-Download) Video Viewing.
 * NEVER imports connectDB or touches the live MongoDB database.
 */

const mockMaterialCreate = jest.fn<any>();
const mockMaterialFind = jest.fn<any>();
const mockMaterialFindById = jest.fn<any>();
const mockMaterialFindByIdAndUpdate = jest.fn<any>();
const mockCourseFindById = jest.fn<any>();
const mockCourseFind = jest.fn<any>();
const mockClassFindById = jest.fn<any>();
const mockUserFindById = jest.fn<any>();
const mockSanityUploadAsset = jest.fn<any>();
const mockNotifySendToMany = jest.fn<any>().mockResolvedValue({ notifiedCount: 1, emailedCount: 0 });

jest.unstable_mockModule('../schemas/models/material.model.js', () => ({
    Material: {
        create: mockMaterialCreate,
        find: mockMaterialFind,
        findById: mockMaterialFindById,
        findByIdAndUpdate: mockMaterialFindByIdAndUpdate,
        findByIdAndDelete: jest.fn<any>(),
        exists: jest.fn<any>(),
    },
}));

jest.unstable_mockModule('../schemas/models/course.model.js', () => ({
    Course: {
        findById: mockCourseFindById,
        find: mockCourseFind,
    },
}));

jest.unstable_mockModule('../schemas/models/class.model.js', () => ({
    Class: {
        findById: mockClassFindById,
    },
}));

jest.unstable_mockModule('../schemas/models/user.model.js', () => ({
    User: {
        findById: mockUserFindById,
    },
}));

jest.unstable_mockModule('../services/sanity.service.js', () => ({
    sanityService: {
        isConfigured: () => true,
        uploadAsset: mockSanityUploadAsset,
        deleteAssetByUrl: jest.fn<any>().mockResolvedValue(true),
    },
    isSafeAssetUrl: (url: string) => /^https:\/\//i.test(String(url || '').trim()),
}));

jest.unstable_mockModule('../services/notification.service.js', () => ({
    NotificationService: {
        send: jest.fn<any>().mockResolvedValue({ notified: true, emailed: false }),
        sendToMany: mockNotifySendToMany,
        notifyAdmins: jest.fn<any>().mockResolvedValue(undefined),
        broadcast: jest.fn<any>().mockResolvedValue(undefined),
    },
}));

jest.unstable_mockModule('../services/mail.service.js', () => ({
    sendMail: jest.fn<any>().mockResolvedValue(true),
    mailService: { sendMail: jest.fn<any>().mockResolvedValue(true) },
    getPortalBaseUrl: jest.fn<any>(() => 'https://mifl.edu.pk'),
}));

const {
    inferMaterialType,
    uploadMaterialAsset,
    uploadMaterial,
    updateMaterial,
} = await import('../controllers/teacher.controller.js');
const { getMyMaterials } = await import('../controllers/student.controller.js');
const { VIDEO_MIME_TYPES, VIDEO_EXTENSIONS, materialUpload } = await import('../middlewares/upload.js');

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

describe('Material Distribution Recorded Video Support & No-Download Enforcement', () => {
    const teacherId = new mongoose.Types.ObjectId().toString();
    const studentId = new mongoose.Types.ObjectId().toString();
    const courseId = new mongoose.Types.ObjectId().toString();
    const materialId = new mongoose.Types.ObjectId().toString();

    beforeEach(() => {
        jest.clearAllMocks();
    });

    it('upload middleware supports recorded video MIME types and extensions separately from chatUpload', () => {
        expect(materialUpload).toBeDefined();
        expect(VIDEO_MIME_TYPES).toEqual(expect.arrayContaining(['video/mp4', 'video/webm', 'video/quicktime', 'video/ogg']));
        expect(VIDEO_EXTENSIONS.has('.mp4')).toBe(true);
        expect(VIDEO_EXTENSIONS.has('.webm')).toBe(true);
        expect(VIDEO_EXTENSIONS.has('.mov')).toBe(true);
    });

    it('inferMaterialType classifies uploaded video files as video even if pdf was passed', () => {
        expect(inferMaterialType('pdf', 'https://cdn.sanity.io/files/proj/prod/lecture1.mp4')).toBe('video');
        expect(inferMaterialType(undefined, 'https://cdn.sanity.io/files/proj/prod/clip.webm?dl=0')).toBe('video');
        expect(inferMaterialType('video', '', 'https://youtu.be/dQw4w9WgXcQ')).toBe('video');
        expect(inferMaterialType(undefined, 'https://cdn.sanity.io/files/proj/prod/notes.pdf')).toBe('pdf');
        expect(inferMaterialType(undefined, 'https://cdn.sanity.io/files/proj/prod/guide.docx')).toBe('doc');
    });

    it('uploadMaterialAsset uploads video/mp4 to Sanity and returns materialType video', async () => {
        mockSanityUploadAsset.mockResolvedValueOnce({
            url: 'https://cdn.sanity.io/files/proj/prod/abc123.mp4',
        });
        const res = makeRes();
        await uploadMaterialAsset({
            file: {
                buffer: Buffer.from('fake-mp4-bytes'),
                originalname: 'lecture-01.mp4',
                mimetype: 'video/mp4',
            },
        }, res);
        expect(res.statusCode).toBe(201);
        expect(res.body).toMatchObject({
            url: 'https://cdn.sanity.io/files/proj/prod/abc123.mp4',
            filename: 'lecture-01.mp4',
            contentType: 'video/mp4',
            materialType: 'video',
        });
    });

    it('uploadMaterial saves recorded video with type video, notifies enrolled students, and updateMaterial preserves video type', async () => {
        mockCourseFindById.mockReturnValueOnce(makeChain({
            _id: courseId,
            title: 'Web Development',
            teacher: teacherId,
            enrolledStudents: [studentId],
            batches: [],
        }));
        mockMaterialCreate.mockImplementationOnce(async (payload: any) => ({ _id: materialId, ...payload }));

        const resCreate = makeRes();
        await uploadMaterial({
            user: { id: teacherId, role: 'teacher' },
            body: {
                title: 'Lecture 1 Recording',
                description: 'Intro to Express',
                type: 'pdf', // Even if stale client passed pdf, .mp4 must be stored as video
                course: courseId,
                fileUrl: 'https://cdn.sanity.io/files/proj/prod/lecture1.mp4',
            },
        }, resCreate);

        expect(resCreate.statusCode).toBe(201);
        expect(mockMaterialCreate).toHaveBeenCalledWith(expect.objectContaining({
            title: 'Lecture 1 Recording',
            type: 'video',
            fileUrl: 'https://cdn.sanity.io/files/proj/prod/lecture1.mp4',
        }));
        expect(mockNotifySendToMany).toHaveBeenCalledWith(expect.objectContaining({
            recipientIds: [studentId],
            title: 'New Recorded Lecture: Lecture 1 Recording',
        }));

        // Updating title/description without replacing file preserves type: 'video'
        mockMaterialFindById.mockResolvedValueOnce({
            _id: materialId,
            teacher: teacherId,
            type: 'video',
            fileUrl: 'https://cdn.sanity.io/files/proj/prod/lecture1.mp4',
        });
        mockMaterialFindByIdAndUpdate.mockResolvedValueOnce({
            _id: materialId,
            title: 'Lecture 1 Updated',
            type: 'video',
            fileUrl: 'https://cdn.sanity.io/files/proj/prod/lecture1.mp4',
        });

        const resUpdate = makeRes();
        await updateMaterial({
            params: { id: materialId },
            user: { id: teacherId, role: 'teacher' },
            body: { title: 'Lecture 1 Updated' },
        }, resUpdate);
        expect(resUpdate.statusCode).toBe(200);
        expect(mockMaterialFindByIdAndUpdate).toHaveBeenCalledWith(
            materialId,
            { $set: expect.objectContaining({ title: 'Lecture 1 Updated' }) },
            { new: true, runValidators: true }
        );
    });

    it('getMyMaterials returns both recorded videos and downloadable PDFs to enrolled students', async () => {
        mockUserFindById.mockReturnValueOnce(makeChain({ currentClass: null }));
        mockCourseFind.mockReturnValueOnce(makeChain([{ _id: courseId }]));
        mockMaterialFind.mockReturnValueOnce(makeChain([
            {
                _id: materialId,
                title: 'Lecture 1 Recording',
                type: 'video',
                fileUrl: 'https://cdn.sanity.io/files/proj/prod/lecture1.mp4',
                course: { _id: courseId, title: 'Web Development' },
            },
            {
                _id: new mongoose.Types.ObjectId().toString(),
                title: 'Week 1 Notes',
                type: 'pdf',
                fileUrl: 'https://cdn.sanity.io/files/proj/prod/notes.pdf',
                course: { _id: courseId, title: 'Web Development' },
            },
        ]));

        const res = makeRes();
        await getMyMaterials({ user: { id: studentId, role: 'student' }, query: {} }, res);
        expect(res.statusCode).toBe(200);
        expect(res.body.materials).toHaveLength(2);
        expect(res.body.materials[0].type).toBe('video');
        expect(res.body.materials[1].type).toBe('pdf');
    });

    it('student and teacher UIs, routes, and CSP enforce video playback without video download controls', () => {
        const studentHtml = fs.readFileSync(path.resolve(process.cwd(), 'public/protected/student/course-files.html'), 'utf8');
        const staffHtml = fs.readFileSync(path.resolve(process.cwd(), 'public/protected/staff/index.html'), 'utf8');
        const teacherRoutes = fs.readFileSync(path.resolve(process.cwd(), 'routes/teacher.routes.ts'), 'utf8');
        const securityTs = fs.readFileSync(path.resolve(process.cwd(), 'middlewares/security.ts'), 'utf8');

        // Student portal: watch-video button for videos, controlsList="nodownload", disablePictureInPicture, contextmenu blocked, download kept ONLY for non-videos
        expect(studentHtml).toContain('data-action="watch-video"');
        expect(studentHtml).toContain('controlsList="nodownload"');
        expect(studentHtml).toContain('disablePictureInPicture');
        expect(studentHtml).toContain("addEventListener('contextmenu', (e) => e.preventDefault())");
        expect(studentHtml).toMatch(/isVideo\s*\?\s*`<button type="button" data-action="watch-video"/);

        // Teacher inventory UI: accepts video files + Recorded Video URL mode + no-download preview
        expect(staffHtml).toContain('.mp4,.webm,.ogv,.mov,.m4v');
        expect(staffHtml).toContain('id="videoUrlInput"');
        expect(staffHtml).toContain('controlsList="nodownload"');

        // Route + CSP media-src
        expect(teacherRoutes).toContain("materialUpload.single('file')");
        expect(securityTs).toContain('"media-src": ["\'self\'", "https:", "blob:"]');
    });
});
