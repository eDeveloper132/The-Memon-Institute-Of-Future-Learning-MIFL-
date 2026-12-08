/**
 * Pure, timezone-safe course schedule date validation and attendance window evaluation.
 * Calendar-day comparisons use YYYY-MM-DD keys so a course starting on 2026-12-10
 * allows attendance throughout 2026-12-10 and blocks 2026-12-09.
 */

export type CourseScheduleStatus = 'not_started' | 'active' | 'ended' | 'unscheduled';

export interface CourseScheduleDates {
    startDate?: Date | string | null | undefined;
    endDate?: Date | string | null | undefined;
}

export interface CourseScheduleEvaluation {
    status: CourseScheduleStatus;
    canMarkAttendance: boolean;
    startDate: string | null;
    endDate: string | null;
    message: string | null;
}

export interface AttendanceWindowResult {
    allowed: boolean;
    code?: 'COURSE_NOT_STARTED' | 'COURSE_ENDED' | 'DATE_OUT_OF_RANGE';
    status: CourseScheduleStatus;
    startDate: string | null;
    endDate: string | null;
    message: string | null;
}

export function toUtcDayKey(value: Date | string | null | undefined): string | null {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'string') {
        const trimmed = value.trim();
        if (!trimmed) return null;
        if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
            const parsed = new Date(`${trimmed}T00:00:00.000Z`);
            if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== trimmed) {
                return null;
            }
            return trimmed;
        }
        const parsed = new Date(trimmed);
        if (Number.isNaN(parsed.getTime())) return null;
        return parsed.toISOString().slice(0, 10);
    }
    if (value instanceof Date) {
        if (Number.isNaN(value.getTime())) return null;
        return value.toISOString().slice(0, 10);
    }
    return null;
}

export function formatScheduleDayLabel(dayKey: string | null): string {
    if (!dayKey) return '';
    const d = new Date(`${dayKey}T00:00:00.000Z`);
    if (Number.isNaN(d.getTime())) return dayKey;
    return d.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
    });
}

export function parseCourseScheduleDates(
    rawStart: unknown,
    rawEnd: unknown,
    existing?: CourseScheduleDates
):
    | { ok: true; startDate: Date | null | undefined; endDate: Date | null | undefined }
    | { ok: false; message: string } {
    const parseSingle = (
        raw: unknown,
        label: string
    ): { ok: true; value: Date | null | undefined } | { ok: false; message: string } => {
        if (raw === undefined) return { ok: true, value: undefined };
        if (raw === null || String(raw).trim() === '') return { ok: true, value: null };
        const dayKey = toUtcDayKey(raw as Date | string);
        if (!dayKey) {
            return { ok: false, message: `Invalid ${label}` };
        }
        return { ok: true, value: new Date(`${dayKey}T00:00:00.000Z`) };
    };

    const parsedStart = parseSingle(rawStart, 'course start date');
    if (!parsedStart.ok) return parsedStart;

    const parsedEnd = parseSingle(rawEnd, 'course end date');
    if (!parsedEnd.ok) return parsedEnd;

    const effectiveStartKey =
        parsedStart.value === undefined
            ? toUtcDayKey(existing?.startDate)
            : toUtcDayKey(parsedStart.value);
    const effectiveEndKey =
        parsedEnd.value === undefined
            ? toUtcDayKey(existing?.endDate)
            : toUtcDayKey(parsedEnd.value);

    if (effectiveStartKey && effectiveEndKey && effectiveEndKey < effectiveStartKey) {
        return {
            ok: false,
            message: 'Course end date cannot be earlier than the course start date',
        };
    }

    return {
        ok: true,
        startDate: parsedStart.value,
        endDate: parsedEnd.value,
    };
}

export function evaluateCourseSchedule(
    course: CourseScheduleDates | null | undefined,
    referenceDate: Date | string = new Date()
): CourseScheduleEvaluation {
    const startKey = toUtcDayKey(course?.startDate);
    const endKey = toUtcDayKey(course?.endDate);
    const refKey = toUtcDayKey(referenceDate) || new Date().toISOString().slice(0, 10);

    if (!startKey && !endKey) {
        return {
            status: 'unscheduled',
            canMarkAttendance: true,
            startDate: null,
            endDate: null,
            message: null,
        };
    }

    const startLabel = formatScheduleDayLabel(startKey);
    const endLabel = formatScheduleDayLabel(endKey);

    if (startKey && refKey < startKey) {
        const rangeText = endKey ? `${startLabel} to ${endLabel}` : startLabel;
        return {
            status: 'not_started',
            canMarkAttendance: false,
            startDate: startKey,
            endDate: endKey,
            message: `Course has not started yet. Estimated schedule: ${rangeText}.`,
        };
    }

    if (endKey && refKey > endKey) {
        return {
            status: 'ended',
            canMarkAttendance: false,
            startDate: startKey,
            endDate: endKey,
            message: `Course ended on ${endLabel}. Attendance can no longer be marked.`,
        };
    }

    return {
        status: 'active',
        canMarkAttendance: true,
        startDate: startKey,
        endDate: endKey,
        message: null,
    };
}

/**
 * Enforces that teachers CANNOT mark attendance when:
 * 1. The course has not started yet (today < startDate),
 * 2. The course has already ended (today > endDate), OR
 * 3. The chosen attendance date itself falls outside [startDate, endDate].
 */
export function isAttendanceDateAllowedForCourse(
    course: CourseScheduleDates | null | undefined,
    attendanceDate: Date | string,
    now: Date | string = new Date()
): AttendanceWindowResult {
    const currentStatus = evaluateCourseSchedule(course, now);
    if (currentStatus.status === 'not_started') {
        return {
            allowed: false,
            code: 'COURSE_NOT_STARTED',
            status: 'not_started',
            startDate: currentStatus.startDate,
            endDate: currentStatus.endDate,
            message:
                currentStatus.message ||
                'Course has not started yet. Attendance cannot be marked until the course starts.',
        };
    }

    if (currentStatus.status === 'ended') {
        return {
            allowed: false,
            code: 'COURSE_ENDED',
            status: 'ended',
            startDate: currentStatus.startDate,
            endDate: currentStatus.endDate,
            message:
                currentStatus.message ||
                'Course has already ended. Attendance can no longer be marked.',
        };
    }

    const attKey = toUtcDayKey(attendanceDate);
    const startKey = currentStatus.startDate;
    const endKey = currentStatus.endDate;

    if (attKey && startKey && attKey < startKey) {
        return {
            allowed: false,
            code: 'DATE_OUT_OF_RANGE',
            status: currentStatus.status,
            startDate: startKey,
            endDate: endKey,
            message: `Attendance date cannot be earlier than the course start date (${formatScheduleDayLabel(startKey)}).`,
        };
    }

    if (attKey && endKey && attKey > endKey) {
        return {
            allowed: false,
            code: 'DATE_OUT_OF_RANGE',
            status: currentStatus.status,
            startDate: startKey,
            endDate: endKey,
            message: `Attendance date cannot be later than the course end date (${formatScheduleDayLabel(endKey)}).`,
        };
    }

    return {
        allowed: true,
        status: currentStatus.status,
        startDate: startKey,
        endDate: endKey,
        message: null,
    };
}
