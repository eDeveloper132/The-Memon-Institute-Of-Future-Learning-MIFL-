import type { Request, Response } from 'express';
import { User } from '../schemas/models/user.model.js';
import jwt from 'jsonwebtoken';
import chalk from 'chalk';
import { mailService, getPortalBaseUrl } from '../services/mail.service.js';
import crypto from 'crypto';
import { emailTemplates } from '../services/emailTemplates.js';
import { sanityService } from '../services/sanity.service.js';
import { NotificationService } from '../services/notification.service.js';
import { getJwtSecret } from '../middlewares/auth.js';

/**
 * Generate JWT Token
 * @param id User ID
 * @param role User Role
 * @param expiresIn Token expiration (e.g., '1d', '30d')
 */
const generateToken = (id: string, role: string, expiresIn: any = '1d') => {
    return jwt.sign({ id, role }, getJwtSecret(), {
        expiresIn,
    });
};

/**
 * Generate Reset Token (Short lived - 1 hour)
 */
const generateResetToken = (id: string) => {
    return jwt.sign({ id }, getJwtSecret(), {
        expiresIn: '1h',
    });
};

/**
 * Auth Controller
 */
export const signup = async (req: Request, res: Response) => {
    try {
        const { name, email, password, phoneNumber, address, role } = req.body || {};

        // P0 Security Boundary: Public signup NEVER permits privileged roles.
        if (role !== undefined && role !== null && String(role).trim() !== '' && String(role).trim().toLowerCase() !== 'student') {
            return res.status(403).json({
                message: 'Public registration is restricted to student accounts. Contact an administrator for staff or parent accounts.',
            });
        }

        if (!name || !email || !password) {
            return res.status(400).json({ message: 'Name, email, and password are required' });
        }

        console.log(`[Auth] Processing signup for email: ${email}`);
        const sanitizedEmail = String(email).toLowerCase().trim();
        const userExists = await User.findOne({ email: sanitizedEmail });
        if (userExists) {
            console.log(`[Auth] Signup failed: User ${sanitizedEmail} already exists`);
            return res.status(400).json({ message: 'User already exists' });
        }

        const verificationToken = crypto.randomBytes(32).toString('hex');

        // Always hardcode role: 'student' server-side regardless of request payload
        const user = await User.create({
            name: String(name).trim(),
            email: sanitizedEmail,
            password,
            phoneNumber,
            address,
            role: 'student',
            isEmailVerified: false,
            emailVerificationToken: verificationToken,
        });

        console.log(`[Auth] User created successfully: ${user._id}. Sending verification email.`);
        
        const protocol = String(req.headers['x-forwarded-proto'] || req.protocol);
        const baseUrl = getPortalBaseUrl(req.get('host'), protocol);
        const verificationUrl = `${protocol}://${req.get('host')}/api/auth/verify-email/${verificationToken}`;

        await mailService.sendMail({
            to: user.email,
            subject: 'Verify Your Email - MIFL',
            html: emailTemplates.verification(user.name, verificationUrl),
        });

        await NotificationService.notifyAdmins({
            type: 'SYSTEM',
            title: 'New User Registration',
            content: `${user.name} (${user.email}) registered as a ${user.role}.`,
            data: { userId: user._id, role: user.role, email: user.email, baseUrl },
            priority: 'medium',
            baseUrl,
        });

        res.status(201).json({
            message: 'User registered successfully. Please check your email to verify your account.',
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
            },
        });
    } catch (error: any) {
        console.error(chalk.red('Signup error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const login = async (req: any, res: Response) => {
    try {
        const { email, password, rememberMe } = req.body;
        
        if (!email || !password) {
            return res.status(400).json({ message: 'Email and password are required' });
        }

        const sanitizedEmail = email.toLowerCase().trim();
        console.log(`[Auth] Login attempt for: ${sanitizedEmail}`);

        const user = await User.findOne({ email: sanitizedEmail }).select('+password');
        
        if (!user) {
            console.log(`[Auth] Login failed: User not found for ${sanitizedEmail}`);
            return res.status(401).json({ message: 'Invalid email or password' });
        }

        const isMatch = await user.comparePassword(password);
        if (!isMatch) {
            console.log(`[Auth] Login failed: Password mismatch for ${sanitizedEmail}`);
            return res.status(401).json({ message: 'Invalid email or password' });
        }

        if (!user.isEmailVerified) {
            console.log(`[Auth] Login failed: Email not verified for ${sanitizedEmail}`);
            return res.status(403).json({ 
                message: 'Email not verified. Please verify your email before logging in.',
                requiresVerification: true,
                email: user.email 
            });
        }

        if (user.status !== 'active') {
            console.log(`[Auth] Login failed: Account ${user.status} for ${sanitizedEmail}`);
            return res.status(403).json({ message: `Your account is ${user.status}. Please contact support.` });
        }

        console.log(`[Auth] User logged in: ${user._id} (${user.role})`);
        
        // Match JWT expiration with cookie maxAge
        const tokenExpiresIn = rememberMe ? '30d' : '1d';
        const token = generateToken(user._id.toString(), user.role, tokenExpiresIn);

        const maxAge = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;

        res.cookie('token', token, {
            httpOnly: true,
            secure: process.env.NODE_ENV === 'production',
            maxAge,
            path: '/',
            sameSite: 'lax'
        });

        // Emit activity to admins
        if (req.io) {
            req.io.to('role:admin').emit('activity', {
                type: 'USER_LOGIN',
                user: {
                    id: user._id,
                    name: user.name,
                    role: user.role
                },
                timestamp: new Date()
            });
        }

        res.status(200).json({
            message: 'Logged in successfully',
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role,
            },
        });
    } catch (error: any) {
        console.error(chalk.red('Login error:'), error);
        res.status(500).json({ message: 'Internal server error during login' });
    }
};

export const logout = (req: any, res: Response) => {
    console.log(`[Auth] User logging out`);
    
    // Optional: Emit activity to admins
    if (req.io && req.user) {
        req.io.to('role:admin').emit('activity', {
            type: 'USER_LOGOUT',
            userId: req.user.id,
            timestamp: new Date()
        });
    }

    res.cookie('token', '', { maxAge: 1, path: '/' });
    res.status(200).json({ message: 'Logged out successfully' });
};

export const verifyEmail = async (req: Request, res: Response) => {
    try {
        const { token } = req.params;
        
        // Find user by token
        const user = await User.findOne({ emailVerificationToken: token as string });

        if (!user) {
            console.log(`[Auth] Email verification failed: Invalid token ${token}`);
            return res.status(400).send('<h1>Invalid or expired verification link</h1>');
        }

        // Use findByIdAndUpdate to avoid validation issues with unselected required fields (like password)
        await User.findByIdAndUpdate(user._id, {
            $set: { isEmailVerified: true },
            $unset: { emailVerificationToken: 1 }
        });

        console.log(`[Auth] Email verified for user: ${user._id}`);

        try {
            const protocol = String(req.headers['x-forwarded-proto'] || req.protocol);
            const baseUrl = getPortalBaseUrl(req.get('host'), protocol);
            await mailService.sendMail({
                to: user.email,
                subject: 'Welcome to MIFL Portal — Account Verified',
                html: emailTemplates.welcome(user.name, user.role, baseUrl),
            });
        } catch (mailErr) {
            console.error(chalk.red('[Auth] Welcome email failed after verification:'), mailErr);
        }

        // Redirect to login page with success message
        res.redirect('/api/auth/login?verified=true');
    } catch (error) {
        console.error(chalk.red('Verify Email error:'), error);
        res.status(500).send('<h1>Internal server error during verification</h1>');
    }
};

export const resendVerification = async (req: Request, res: Response) => {
    try {
        const { email } = req.body;
        if (!email) return res.status(400).json({ message: 'Email is required' });

        const sanitizedEmail = email.toLowerCase().trim();
        const user = await User.findOne({ email: sanitizedEmail });

        if (!user) {
            console.log(`[Auth] Resend verification failed: User not found for ${sanitizedEmail}`);
            return res.status(404).json({ message: 'User not found' });
        }
        if (user.isEmailVerified) return res.status(400).json({ message: 'Email is already verified' });

        const verificationToken = crypto.randomBytes(32).toString('hex');
        
        // Use findByIdAndUpdate to avoid validation issues
        await User.findByIdAndUpdate(user._id, {
            $set: { emailVerificationToken: verificationToken }
        });

        const protocol = req.headers['x-forwarded-proto'] || req.protocol;
        const verificationUrl = `${protocol}://${req.get('host')}/api/auth/verify-email/${verificationToken}`;

        console.log(`[Auth] Resending verification email to ${sanitizedEmail}`);
        await mailService.sendMail({
            to: user.email,
            subject: 'Verify Your Email - MIFL',
            html: emailTemplates.verification(user.name, verificationUrl),
        });

        res.status(200).json({ message: 'Verification email resent successfully' });
    } catch (error) {
        console.error(chalk.red('Resend Verification error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const forgotPassword = async (req: Request, res: Response) => {
    try {
        const { email } = req.body;
        if (!email) return res.status(400).json({ message: 'Email is required' });

        const sanitizedEmail = email.toLowerCase().trim();
        console.log(`[Auth] Forgot Password request for: ${sanitizedEmail}`);

        const user = await User.findOne({ email: sanitizedEmail });
        if (!user) {
            // Still return 200 to prevent user enumeration attacks
            console.log(`[Auth] Forgot Password: User not found for ${sanitizedEmail}`);
            return res.status(200).json({ message: 'If a user with that email exists, a recovery link has been sent.' });
        }

        const resetToken = generateResetToken(user._id.toString());
        const protocol = req.headers['x-forwarded-proto'] || req.protocol;
        const resetUrl = `${protocol}://${req.get('host')}/api/auth/reset-password/${resetToken}`;

        console.log(`[Auth] Sending password reset email to ${sanitizedEmail}`);
        await mailService.sendMail({
            to: user.email,
            subject: 'Password Reset Request - MIFL',
            html: emailTemplates.passwordReset(resetUrl),
        });

        res.status(200).json({ message: 'Password recovery instructions sent to your email' });
    } catch (error: any) {
        console.error(chalk.red('Forgot Password error:'), error.message);
        res.status(500).json({ message: 'Internal server error while sending email' });
    }
};

export const resetPassword = async (req: Request, res: Response) => {
    try {
        const { token } = req.params;
        const { password } = req.body;

        if (!password || password.length < 6) {
            return res.status(400).json({ message: 'Password must be at least 6 characters long' });
        }

        const decoded: any = jwt.verify(token as string, getJwtSecret());
        const user = await User.findById(decoded.id);

        if (!user) {
            return res.status(404).json({ message: 'User not found or token is invalid' });
        }

        user.password = password;
        await user.save();

        try {
            const protocol = String(req.headers['x-forwarded-proto'] || req.protocol);
            const baseUrl = getPortalBaseUrl(req.get('host'), protocol);
            await mailService.sendMail({
                to: user.email,
                subject: 'Your MIFL Password Was Changed',
                html: emailTemplates.passwordChanged(user.name, baseUrl),
            });
        } catch (mailErr) {
            console.error(chalk.red('[Auth] Password changed confirmation email failed:'), mailErr);
        }

        res.status(200).json({ message: 'Password has been reset successfully' });
    } catch (error: any) {
        console.error(chalk.red('Reset Password error:'), error.message);
        if (error instanceof jwt.JsonWebTokenError) {
            return res.status(400).json({ message: 'Invalid or expired token' });
        }
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const getMe = async (req: any, res: Response) => {
    try {
        const user = await User.findById(req.user.id);
        if (!user) return res.status(404).json({ message: 'User not found' });
        res.status(200).json({ user });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const updateProfile = async (req: any, res: Response) => {
    try {
        const allowedUpdates = [
            'name', 'phoneNumber', 'address', 'dateOfBirth', 'gender', 
            'bloodGroup', 'emergencyContact', 'qualification'
        ];
        
        const updates: any = {};
        const unsetFields: Record<string, 1> = {};
        let oldAvatarToCleanup: string | undefined;

        Object.keys(req.body).forEach(key => {
            if (allowedUpdates.includes(key)) {
                updates[key] = req.body[key];
            }
        });

        if (req.body.profilePicture === null || req.body.profilePicture === '') {
            const existing = await User.findById(req.user.id).select('profilePicture');
            oldAvatarToCleanup = existing?.profilePicture;
            unsetFields.profilePicture = 1;
        }

        const updateOp: Record<string, unknown> = {};
        if (Object.keys(updates).length > 0) updateOp.$set = updates;
        if (Object.keys(unsetFields).length > 0) updateOp.$unset = unsetFields;

        const user = await User.findByIdAndUpdate(req.user.id, updateOp, { new: true });
        if (!user) return res.status(404).json({ message: 'User not found' });

        if (oldAvatarToCleanup) {
            await sanityService.deleteAssetByUrl(oldAvatarToCleanup);
        }

        res.status(200).json({ message: 'Profile updated successfully', user });
    } catch (error) {
        console.error(chalk.red('Update Profile error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

export const uploadAvatar = async (req: any, res: Response) => {
    try {
        if (!req.file) return res.status(400).json({ message: 'No file uploaded' });
        if (!sanityService.isConfigured()) {
            return res.status(503).json({ message: 'Media storage service is not configured' });
        }

        const existingUser = await User.findById(req.user.id).select('profilePicture');
        const previousAvatar = existingUser?.profilePicture;

        const asset = await sanityService.uploadAsset(
            req.file.buffer,
            req.file.originalname,
            req.file.mimetype
        );

        const user = await User.findByIdAndUpdate(req.user.id, {
            $set: { profilePicture: asset.url }
        }, { new: true });

        if (previousAvatar && previousAvatar !== asset.url) {
            await sanityService.deleteAssetByUrl(previousAvatar);
        }

        res.status(200).json({ 
            message: 'Avatar uploaded successfully', 
            profilePicture: asset.url,
            user 
        });
    } catch (error) {
        console.error(chalk.red('Upload Avatar error:'), error);
        res.status(500).json({ message: 'Internal server error' });
    }
};

// EMAIL CHANGE LOGIC (3-Step Double Verification)

/**
 * Step 1: User requests email change.
 * System sends verification link to CURRENT email to confirm owner intent.
 */
export const requestEmailChange = async (req: Request, res: Response) => {
    try {
        const { email } = req.body;
        const user = await User.findOne({ email, isEmailVerified: true });
        if (!user) return res.status(404).json({ message: 'Verified user not found' });

        const changeToken = jwt.sign({ id: user._id, step: 'intent' }, getJwtSecret(), { expiresIn: '1h' });
        const protocol = req.headers['x-forwarded-proto'] || req.protocol;
        const changeUrl = `${protocol}://${req.get('host')}/api/auth/reset-email/${changeToken}`;

        await mailService.sendMail({
            to: user.email,
            subject: 'Email Change Request - MIFL',
            html: emailTemplates.emailChangeIntent(changeUrl),
        });

        res.status(200).json({ message: 'Confirmation link sent to your current email' });
    } catch (error) {
        res.status(500).json({ message: 'Internal server error' });
    }
};

/**
 * Step 2: User provides NEW email.
 * System sends verification link to the NEW email to prove access.
 */
export const initiateNewEmailVerification = async (req: Request, res: Response) => {
    try {
        const { token } = req.params;
        const { newEmail } = req.body;

        const decoded: any = jwt.verify(token as string, getJwtSecret());
        if (decoded.step !== 'intent') return res.status(400).json({ message: 'Invalid token step' });

        const existingUser = await User.findOne({ email: newEmail });
        if (existingUser) return res.status(400).json({ message: 'This email is already in use' });

        const user = await User.findById(decoded.id);
        if (!user) return res.status(404).json({ message: 'User not found' });

        // Save proposed email temporarily
        user.pendingEmail = newEmail;
        const finalToken = jwt.sign({ id: user._id, step: 'confirm', newEmail }, getJwtSecret(), { expiresIn: '1h' });
        await user.save();

        const protocol = req.headers['x-forwarded-proto'] || req.protocol;
        const confirmUrl = `${protocol}://${req.get('host')}/api/auth/confirm-email-change/${finalToken}`;

        await mailService.sendMail({
            to: newEmail,
            subject: 'Verify Your New Email - MIFL',
            html: emailTemplates.emailChangeVerify(confirmUrl),
        });

        res.status(200).json({ message: 'Verification link sent to your NEW email address' });
    } catch (error) {
        res.status(400).json({ message: 'Invalid token' });
    }
};

/**
 * Step 3: User clicks link in NEW email.
 * System performs the actual swap in database.
 */
export const confirmEmailChange = async (req: Request, res: Response) => {
    try {
        const { token } = req.params;
        const decoded: any = jwt.verify(token as string, getJwtSecret());
        if (decoded.step !== 'confirm') return res.status(400).send('<h1>Invalid link</h1>');

        const user = await User.findById(decoded.id);
        if (!user || !user.pendingEmail || user.pendingEmail !== decoded.newEmail) {
            return res.status(400).send('<h1>Email change no longer valid</h1>');
        }

        const oldEmail = user.email;
        const newEmail = user.pendingEmail;

        // Use findByIdAndUpdate to avoid validation issues with unselected fields
        await User.findByIdAndUpdate(user._id, {
            $set: { 
                email: newEmail,
                isEmailVerified: true 
            },
            $unset: { pendingEmail: 1 }
        });

        console.log(`[Auth] Email updated for user: ${user._id} to ${newEmail}`);

        try {
            const protocol = String(req.headers['x-forwarded-proto'] || req.protocol);
            const baseUrl = getPortalBaseUrl(req.get('host'), protocol);
            await Promise.allSettled([
                mailService.sendMail({
                    to: oldEmail,
                    subject: 'Security Alert: Your MIFL Email Address Was Changed',
                    html: emailTemplates.emailChanged(user.name, newEmail, true, baseUrl),
                }),
                mailService.sendMail({
                    to: newEmail,
                    subject: 'Email Address Updated — MIFL Portal',
                    html: emailTemplates.emailChanged(user.name, newEmail, false, baseUrl),
                }),
            ]);
        } catch (mailErr) {
            console.error(chalk.red('[Auth] Email change confirmation alert failed:'), mailErr);
        }

        res.redirect('/api/auth/success?type=email_updated');
    } catch (error) {
        console.error(chalk.red('Confirm Email Change error:'), error);
        res.status(400).send('<h1>Link expired or invalid</h1>');
    }
};
