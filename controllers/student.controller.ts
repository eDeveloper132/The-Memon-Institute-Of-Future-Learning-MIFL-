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
import { NotificationService } from '../services/notification.service.js';
import { mailService, getPortalBaseUrl } from '../services/mail.service.js';
import { emailTemplates } from '../services/emailTemplates.js';
import { canDirectMessage } from '../services/messaging.service.js';
import mongoose from 'mongoose';
import chalk from 'chalk';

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
        const course = await Course.findById(courseId);
        if (!course) return res.status(404).json({ message: 'Course not found' });

        if (course.enrolledStudents.includes(req.user.id)) {
            return res.status(400).json({ message: 'Already enrolled' });
        }

        course.enrolledStudents.push(req.user.id);
        await course.save();

        // Notify Admins, Teacher, and Parent (in-app + email); send email-only confirmation to Student
        try {
            const student = await User.findById(req.user.id).select('name email role parent notificationPrefs');
            const studentName = student?.name || 'A student';
            const baseUrl = getRequestBaseUrl(req);

            const tasks: Promise<unknown>[] = [
                NotificationService.notifyAdmins({
                    type: 'ENROLLMENT',
                    title: `New Course Enrollment: ${course.title}`,
                    content: `${studentName} has enrolled in "${course.title}".`,
                    data: {
                        template: 'enrollment',
                        status: 'Enrolled',
                        targetType: 'Course',
                        targetName: course.title,
                        applicantName: studentName,
                        isAdminAlert: true,
                        courseId: course._id,
                        studentId: req.user.id,
                        baseUrl,
                    },
                    priority: 'medium',
                    baseUrl,
                }),
            ];

            if (student?.email && student.notificationPrefs?.email !== false) {
                tasks.push(
                    mailService.sendMail({
                        to: student.email,
                        subject: `[MIFL] Enrollment Confirmed: ${course.title}`,
                        html: emailTemplates.enrollmentUpdate(
                            {
                                status: 'Approved',
                                targetType: 'Course',
                                targetName: course.title,
                                remarks: `You are now enrolled in "${course.title}".`,
                            },
                            student.role || 'student',
                            baseUrl
                        ),
                    })
                );
            }

            if (course.teacher) {
                tasks.push(
                    NotificationService.send({
                        recipient: course.teacher as any,
                        type: 'ENROLLMENT',
                        title: `New Student Enrolled: ${studentName}`,
                        content: `${studentName} has enrolled in your course "${course.title}".`,
                        data: {
                            template: 'enrollment',
                            status: 'Approved',
                            targetType: 'Course',
                            targetName: course.title,
                            applicantName: studentName,
                            isTeacher: true,
                            baseUrl,
                        },
                        priority: 'medium',
                    })
                );
            }

            if (student?.parent) {
                tasks.push(
                    NotificationService.send({
                        recipient: student.parent as any,
                        type: 'ENROLLMENT',
                        title: `Child Enrolled in Course: ${course.title}`,
                        content: `${studentName} has enrolled in the course "${course.title}".`,
                        data: {
                            template: 'enrollment',
                            status: 'Approved',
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

        res.status(200).json({ message: 'Enrolled successfully' });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getMyAttendance = async (req: any, res: Response) => {
    try {
        const records = await Attendance.find({ student: req.user.id }).populate('course', 'title');
        res.status(200).json({ records });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getMyResults = async (req: any, res: Response) => {
    try {
        const results = await Grade.find({ student: req.user.id }).populate({
            path: 'exam',
            populate: { path: 'course', select: 'title' }
        });
        res.status(200).json({ results });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * STUDENT - FINANCIAL LOGIC
 */
export const getMyFees = async (req: any, res: Response) => {
    try {
        const vouchers = await Fee.find({ student: req.user.id }).sort({ dueDate: -1 });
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
        const user = await User.findById(req.user.id);
        if (!user || !user.currentClass) return res.status(200).json({ assignments: [], submissions: [] });

        const assignments = await Assignment.find({ class: user.currentClass })
            .populate('course', 'title')
            .populate('teacher', 'name');
            
        // Fetch student submissions for these assignments
        const submissions = await Submission.find({ student: req.user.id });

        res.status(200).json({ assignments, submissions });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const submitAssignment = async (req: any, res: Response) => {
    try {
        const { assignmentId } = req.params;
        
        const submission = await Submission.findOneAndUpdate(
            { assignment: assignmentId, student: req.user.id },
            { 
                ...req.body, 
                submittedAt: new Date(),
                status: 'pending' 
            },
            { upsert: true, new: true }
        );

        // Notify teacher (in-app + email); send email-only submission receipt to student
        const [assignment, studentDoc] = await Promise.all([
            Assignment.findById(assignmentId).populate('course', 'title'),
            User.findById(req.user.id).select('name email role notificationPrefs'),
        ]);
        if (assignment) {
            const baseUrl = getRequestBaseUrl(req);
            const courseTitle = (assignment.course as any)?.title;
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
                        studentId: req.user.id,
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
        }

        res.status(201).json({ message: 'Assignment submitted', submission });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getMyMaterials = async (req: any, res: Response) => {
    try {
        const user = await User.findById(req.user.id);

        // Find courses where student is enrolled
        const courses = await Course.find({ enrolledStudents: req.user.id });
        const courseIds = courses.map(c => c._id);

        // Build the $or query conditions
        const orConditions: any[] = [{ course: { $in: courseIds } }];
        
        // Only push the class condition if the user has a currentClass
        if (user && user.currentClass) {
            orConditions.push({ class: user.currentClass });
        }

        // Fetch materials for enrolled courses OR the current class
        const materials = await Material.find({ $or: orConditions })
            .populate('course', 'title')
            .populate('class', 'name')
            .populate('teacher', 'name');

        res.status(200).json({ materials });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * STUDENT - QUIZZES
 */
export const getAvailableQuizzes = async (req: any, res: Response) => {
    try {
        const courses = await Course.find({ enrolledStudents: req.user.id });
        const courseIds = courses.map(c => c._id);

        const quizzes = await Quiz.find({ course: { $in: courseIds }, isActive: true })
            .populate('course', 'title');
            
        const attempts = await QuizAttempt.find({ student: req.user.id });
        res.status(200).json({ quizzes, attempts });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const attemptQuiz = async (req: any, res: Response) => {
    try {
        const { quizId } = req.params;
        const { answers } = req.body; 

        const quiz = await Quiz.findById(quizId);
        if (!quiz) return res.status(404).json({ message: 'Quiz not found' });
        if (!quiz.isActive) return res.status(400).json({ message: 'Quiz is no longer active' });

        const existingAttempt = await QuizAttempt.findOne({ quiz: quizId, student: req.user.id });
        if (existingAttempt) {
            return res.status(400).json({ message: 'Quiz already attempted' });
        }

        let score = 0;
        if (answers && Array.isArray(answers)) {
            answers.forEach((ans: any) => {
                const question = quiz.questions[ans.questionIndex];
                if (question && question.correctAnswer === ans.selectedOption) {
                    score += (question.points || 1);
                }
            });
        }

        const attempt = await QuizAttempt.create({
            quiz: quizId,
            student: req.user.id,
            answers: answers || [],
            score
        });

        // Notify Student, Linked Parent, and Quiz Teacher with quiz result
        try {
            const maxScore = Array.isArray(quiz.questions)
                ? quiz.questions.reduce((sum: number, q: any) => sum + (q.points || 1), 0)
                : 0;
            const percentage = maxScore > 0 ? Math.round((score / maxScore) * 100) : undefined;
            const [studentDoc, courseDoc] = await Promise.all([
                User.findById(req.user.id).select('name parent'),
                quiz.course ? Course.findById(quiz.course).select('title') : Promise.resolve(null),
            ]);
            const studentName = studentDoc?.name || 'Student';
            const courseTitle = courseDoc?.title;
            const baseUrl = getRequestBaseUrl(req);

            const tasks: Promise<unknown>[] = [
                NotificationService.send({
                    recipient: req.user.id,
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

        res.status(201).json({ message: 'Quiz attempt recorded', attempt });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * STUDENT - NOTICES
 */
export const getMyNotices = async (req: any, res: Response) => {
    try {
        const studentClass = req.user.currentClass;
        const now = new Date();

        const query: any = {
            audience: { $in: ['all', 'students'] },
            $or: [{ expiryDate: { $exists: false } }, { expiryDate: { $gte: now } }]
        };
        
        if (studentClass) {
            query.targetClass = studentClass;
        }

        const notices = await Notice.find(query).sort({ isPinned: -1, createdAt: -1 }).populate('author', 'name');
        res.status(200).json({ notices });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getMyRoadmaps = async (req: any, res: Response) => {
    try {
        const studentId = req.user.id;
        const user = await User.findById(studentId).populate('currentClass');
        
        if (!user) return res.status(404).json({ message: 'User not found' });

        // Find courses where the student is directly enrolled OR enrolled via a batch
        const myCourses = await Course.find({
            $or: [
                { enrolledStudents: studentId },
                { 'batches.students': studentId }
            ]
        }).select('title outline curriculumSections');

        let myClass = null;
        if (user.currentClass) {
            myClass = await Class.findById(user.currentClass._id).select('name classOutline classCurriculumSections');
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
