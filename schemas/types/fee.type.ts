import type { Document, Types } from 'mongoose';

export type FeeStatus = 'paid' | 'unpaid' | 'partially_paid' | 'overdue';

export interface IFee extends Document {
    student: Types.ObjectId; // Ref to User
    amount: number;
    paidAmount?: number; // Backward-compatible recorded payment amount (0 or omitted on legacy unpaid/partially_paid docs)
    type: string; // e.g., 'Tuition', 'Library', 'Transport'
    dueDate: Date;
    status: FeeStatus;
    paidDate?: Date;
    paymentMethod?: 'cash' | 'card' | 'online';
    transactionId?: string;
    remarks?: string;
    createdAt: Date;
    updatedAt: Date;
}
