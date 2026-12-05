import { User } from '../schemas/models/user.model.js';
import { RoleChangeLog } from '../schemas/models/roleChangeLog.model.js';
import { NotificationService } from './notification.service.js';
import type { UserRole } from '../schemas/types/user.type.js';
import mongoose from 'mongoose';
import chalk from 'chalk';

export class RoleService {
    /**
     * Transition a user to a new role with auditing and notification
     */
    static async transition(params: {
        userId: string;
        newRole: UserRole;
        trigger: string;
        reason?: string;
        changedBy?: string;
    }): Promise<void> {
        const { userId, newRole, trigger, reason, changedBy } = params;

        const session = await mongoose.startSession();
        session.startTransaction();
        let committed = false;
        let oldRole: UserRole | undefined;

        try {
            // 1. Fetch user to get old role
            const user = await User.findById(userId).session(session);
            if (!user) throw new Error('User not found');

            oldRole = user.role;

            if (oldRole === newRole) {
                await session.abortTransaction();
                return;
            }

            // 2. Update User role
            user.role = newRole;
            await user.save({ session });

            // 3. Log the change
            const logData: any = {
                user: userId,
                oldRole,
                newRole,
                trigger,
                reason
            };
            if (changedBy) logData.changedBy = changedBy;

            await RoleChangeLog.create([logData], { session });

            // 4. Commit transaction
            await session.commitTransaction();
            committed = true;
            console.log(chalk.green(`[Role Service] Transitioned user ${userId} from ${oldRole} to ${newRole}`));
        } catch (error: any) {
            if (!committed) {
                await session.abortTransaction();
            }
            console.error(chalk.red('[Role Service] Transition failed:'), error);
            throw error;
        } finally {
            session.endSession();
        }

        // 5. Notify user AFTER commit (best-effort; never fails or triggers rollback of an already-committed role change)
        try {
            await NotificationService.send({
                recipient: new mongoose.Types.ObjectId(userId) as any,
                type: 'SYSTEM',
                title: 'Account Role Updated',
                content: `Your account role has been changed from ${oldRole} to ${newRole}.`,
                data: { template: 'account', oldRole, newRole, trigger },
                priority: 'high'
            });
        } catch (notifyErr) {
            console.error(chalk.yellow('[Role Service] Post-commit notification failed (role change preserved):'), notifyErr);
        }
    }
}
