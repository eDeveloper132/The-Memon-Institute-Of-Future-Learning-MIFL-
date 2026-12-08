/**
 * Pure, timezone-safe course schedule date validation, tag-day enforcement (MWF / TTS / Daily),
 * attendance window gating, and schedule-aligned attendance performance calculations.
 * Calendar-day comparisons use UTC YYYY-MM-DD keys so a course starting on 2026-12-10
 * allows attendance throughout 2026-12-10 and blocks 2026-12-09.
 */

export type CourseScheduleStatus = 'not_started' | 'active' | 'ended' | 'unscheduled';
export type CourseScheduleDays = 'MWF' | 'TTS' | 'Daily';

export interface CourseScheduleDates {
    startDate?: Date | string | null | undefined;
    endDate?: Date | string | null | undefined;
    scheduleDays?: CourseScheduleDays | string | null | undefined;
}

export interface CourseScheduleEvaluation {
    status: CourseScheduleStatus;
    canMarkAttendance: boolean;
    startDate: string | null;
    endDate: string | null;
    scheduleDays: CourseScheduleDays | null;
    scheduleDaysLabel: string | null;
    message: string | null;
}

export interface AttendanceWindowResult {
    allowed: boolean;
    code?: 'COURSE_NOT_STARTED' | 'COURSE_ENDED' | 'DATE_OUT_OF_RANGE' | 'NON_SCHEDULED_DAY';
    status: CourseScheduleStatus;
    startDate: string | null;
    endDate: string | null;
    scheduleDays: CourseScheduleDays | null;
    scheduleDaysLabel: string | null;
    message: string | null;
}

export interface StudentAttendancePerformance {
    sid: string;
    percentage: number | null;
    hasRecords: boolean;
    totalSessions: number;
    present: number;
    absent: number;
    late: number;
    excused: number;
    standing: 'Excellent' | 'Good' | 'At Risk' | 'No Records';
}

export interface CourseAttendancePerformanceSummary {
    scheduleDays: CourseScheduleDays | null;
    scheduleDaysLabel: string | null;
    expectedScheduledSessions: number;
    conductedScheduledSessions: number;
    totalRecordsCounted: number;
    studentStats: StudentAttendancePerformance[];
    avgAttendance: string;
    atRiskCount: number;
    hasRecords: boolean;
}

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;

const SCHEDULE_DAY_MAP: Record<CourseScheduleDays, ReadonlySet<number>> = {
    MWF: new Set([1, 3, 5]), // Monday, Wednesday, Friday
    TTS: new Set([2, 4, 6]), // Tuesday, Thursday, Saturday
    Daily: new Set([0, 1, 2, 3, 4, 5, 6]), // Every day
};

const SCHEDULE_DAY_LABELS: Record<CourseScheduleDays, string> = {
    MWF: 'MWF (Mon, Wed, Fri)',
    TTS: 'TTS (Tue, Thu, Sat)',
    Daily: 'Daily (Every Day)',
};

export function normalizeCourseScheduleDays(raw: unknown): CourseScheduleDays | null {
    if (raw === null || raw === undefined) return null;
    const upper = String(raw).trim().toUpperCase();
    if (!upper) return null;
    if (upper === 'MWF') return 'MWF';
    if (upper === 'TTS') return 'TTS';
    if (upper === 'DAILY') return 'Daily';
    return null;
}

export function getCourseScheduleDaysLabel(raw: unknown): string | null {
    const normalized = normalizeCourseScheduleDays(raw);
    return normalized ? SCHEDULE_DAY_LABELS[normalized] : null;
}

export function parseCourseScheduleDays(
    raw: unknown
): { ok: true; value: CourseScheduleDays | null | undefined } | { ok: false; message: string } {
    if (raw === undefined) return { ok: true, value: undefined };
    if (raw === null || String(raw).trim() === '') return { ok: true, value: null };
    const normalized = normalizeCourseScheduleDays(raw);
    if (!normalized) {
        return { ok: false, message: 'Course schedule days must be one of MWF, TTS, or Daily' };
    }
    return { ok: true, value: normalized };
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

export function getUtcDayOfWeek(value: Date | string | null | undefined): number | null {
    const dayKey = toUtcDayKey(value);
    if (!dayKey) return null;
    return new Date(`${dayKey}T00:00:00.000Z`).getUTCDay();
}

export function isDateOnCourseScheduleDay(
    scheduleDays: CourseScheduleDays | string | null | undefined,
    value: Date | string | null | undefined
): boolean {
    const normalized = normalizeCourseScheduleDays(scheduleDays);
    if (!normalized || normalized === 'Daily') return true;
    const dow = getUtcDayOfWeek(value);
    if (dow === null) return false;
    return SCHEDULE_DAY_MAP[normalized].has(dow);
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
    const scheduleDays = normalizeCourseScheduleDays(course?.scheduleDays);
    const scheduleDaysLabel = scheduleDays ? SCHEDULE_DAY_LABELS[scheduleDays] : null;
    const refKey = toUtcDayKey(referenceDate) || new Date().toISOString().slice(0, 10);

    if (!startKey && !endKey) {
        return {
            status: 'unscheduled',
            canMarkAttendance: true,
            startDate: null,
            endDate: null,
            scheduleDays,
            scheduleDaysLabel,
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
            scheduleDays,
            scheduleDaysLabel,
            message: `Course has not started yet. Estimated schedule: ${rangeText}.`,
        };
    }

    if (endKey && refKey > endKey) {
        return {
            status: 'ended',
            canMarkAttendance: false,
            startDate: startKey,
            endDate: endKey,
            scheduleDays,
            scheduleDaysLabel,
            message: `Course ended on ${endLabel}. Attendance can no longer be marked.`,
        };
    }

    return {
        status: 'active',
        canMarkAttendance: true,
        startDate: startKey,
        endDate: endKey,
        scheduleDays,
        scheduleDaysLabel,
        message: null,
    };
}

/**
 * Enforces that teachers CANNOT mark attendance when:
 * 1. The course has not started yet (today < startDate),
 * 2. The course has already ended (today > endDate),
 * 3. The chosen attendance date falls outside [startDate, endDate], OR
 * 4. The chosen attendance date is NOT on the course's scheduled tag days (MWF / TTS / Daily).
 */
export function isAttendanceDateAllowedForCourse(
    course: CourseScheduleDates | null | undefined,
    attendanceDate: Date | string,
    now: Date | string = new Date()
): AttendanceWindowResult {
    const currentStatus = evaluateCourseSchedule(course, now);
    const { scheduleDays, scheduleDaysLabel } = currentStatus;

    if (currentStatus.status === 'not_started') {
        return {
            allowed: false,
            code: 'COURSE_NOT_STARTED',
            status: 'not_started',
            startDate: currentStatus.startDate,
            endDate: currentStatus.endDate,
            scheduleDays,
            scheduleDaysLabel,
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
            scheduleDays,
            scheduleDaysLabel,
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
            scheduleDays,
            scheduleDaysLabel,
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
            scheduleDays,
            scheduleDaysLabel,
            message: `Attendance date cannot be later than the course end date (${formatScheduleDayLabel(endKey)}).`,
        };
    }

    if (attKey && scheduleDays && !isDateOnCourseScheduleDay(scheduleDays, attKey)) {
        const dow = getUtcDayOfWeek(attKey);
        const dayName = dow !== null ? DAY_NAMES[dow] : 'this day';
        return {
            allowed: false,
            code: 'NON_SCHEDULED_DAY',
            status: currentStatus.status,
            startDate: startKey,
            endDate: endKey,
            scheduleDays,
            scheduleDaysLabel,
            message: `This course is scheduled on ${scheduleDaysLabel}. Attendance cannot be marked on ${dayName}.`,
        };
    }

    return {
        allowed: true,
        status: currentStatus.status,
        startDate: startKey,
        endDate: endKey,
        scheduleDays,
        scheduleDaysLabel,
        message: null,
    };
}

/**
 * Counts the exact number of scheduled sessions elapsed between course.startDate and min(upToDate, course.endDate)
 * matching course.scheduleDays (MWF / TTS / Daily) in O(1) time with no arbitrary span cap.
 * Returns 0 when startDate is unset or in the future.
 */
export function countScheduledCourseSessions(
    course: CourseScheduleDates | null | undefined,
    upToDate: Date | string = new Date()
): number {
    const startKey = toUtcDayKey(course?.startDate);
    if (!startKey) return 0;

    const endKey = toUtcDayKey(course?.endDate);
    const refKey = toUtcDayKey(upToDate) || new Date().toISOString().slice(0, 10);
    const effectiveEndKey = endKey && endKey < refKey ? endKey : refKey;

    if (effectiveEndKey < startKey) return 0;

    const scheduleDays = normalizeCourseScheduleDays(course?.scheduleDays) || 'Daily';
    const allowedDays = SCHEDULE_DAY_MAP[scheduleDays];

    const startDateObj = new Date(`${startKey}T00:00:00.000Z`);
    const endDateObj = new Date(`${effectiveEndKey}T00:00:00.000Z`);
    const MS_PER_DAY = 24 * 60 * 60 * 1000;
    const totalDays = Math.floor((endDateObj.getTime() - startDateObj.getTime()) / MS_PER_DAY) + 1;
    if (totalDays <= 0) return 0;

    const fullWeeks = Math.floor(totalDays / 7);
    const remainderDays = totalDays % 7;
    const startDow = startDateObj.getUTCDay();

    let count = fullWeeks * allowedDays.size;
    for (let offset = 0; offset < remainderDays; offset++) {
        if (allowedDays.has((startDow + offset) % 7)) {
            count += 1;
        }
    }

    return count;
}

export function classifyAttendanceStanding(
    percentage: number | null
): 'Excellent' | 'Good' | 'At Risk' | 'No Records' {
    if (percentage === null) return 'No Records';
    if (percentage >= 90) return 'Excellent';
    if (percentage >= 75) return 'Good';
    return 'At Risk';
}

export interface CurriculumScheduleValidationResult {
    ok: boolean;
    message?: string;
    violations: string[];
}

const ORDERED_WEEKDAYS = [
    'Monday',
    'Tuesday',
    'Wednesday',
    'Thursday',
    'Friday',
    'Saturday',
    'Sunday',
] as const;

export function getAllowedDayNamesForSchedule(
    scheduleDays: CourseScheduleDays | string | null | undefined
): string[] {
    const normalized = normalizeCourseScheduleDays(scheduleDays);
    if (normalized === 'MWF') return ['Monday', 'Wednesday', 'Friday'];
    if (normalized === 'TTS') return ['Tuesday', 'Thursday', 'Saturday'];
    return [...ORDERED_WEEKDAYS];
}

function normalizeDayName(raw: unknown): string | null {
    if (raw === null || raw === undefined) return null;
    const trimmed = String(raw).trim().toLowerCase();
    const match = DAY_NAMES.find((d) => d.toLowerCase() === trimmed);
    return match || null;
}

/**
 * Enforces that a teacher's course curriculum aligns with the course's configured tag days
 * (MWF / TTS / Daily) and optional start/end dates.
 * Legacy courses with no scheduleDays set remain unrestricted for backward compatibility.
 */
export function validateCurriculumForCourseSchedule(
    course: CourseScheduleDates | null | undefined,
    curriculumSections: unknown
): CurriculumScheduleValidationResult {
    const scheduleDays = normalizeCourseScheduleDays(course?.scheduleDays);
    if (!scheduleDays) {
        return { ok: true, violations: [] };
    }

    const allowedDayNames = getAllowedDayNamesForSchedule(scheduleDays);
    const allowedSet = new Set(allowedDayNames);
    const scheduleLabel = SCHEDULE_DAY_LABELS[scheduleDays];
    const startKey = toUtcDayKey(course?.startDate);
    const endKey = toUtcDayKey(course?.endDate);
    const violations: string[] = [];

    if (!Array.isArray(curriculumSections)) {
        return {
            ok: false,
            message: `Curriculum sections must be an array aligned with ${scheduleLabel}.`,
            violations: ['curriculumSections must be an array'],
        };
    }

    let totalModules = 0;

    curriculumSections.forEach((sec: any, sIdx: number) => {
        const secLabel = String(sec?.title || `Section ${sIdx + 1}`).trim();
        const modules = Array.isArray(sec?.modules) ? sec.modules : [];
        totalModules += modules.length;

        modules.forEach((mod: any, mIdx: number) => {
            const modLabel = String(mod?.title || `Module ${mIdx + 1}`).trim();
            const daySchedules = Array.isArray(mod?.daySchedules) ? mod.daySchedules : [];

            if (daySchedules.length === 0) {
                violations.push(
                    `${secLabel} > ${modLabel}: must include at least one day schedule entry on ${scheduleLabel}`
                );
                return;
            }

            daySchedules.forEach((entry: any, dIdx: number) => {
                const entryLabel = `${secLabel} > ${modLabel} (Day #${dIdx + 1})`;
                const normalizedDow = normalizeDayName(entry?.dayOfWeek);

                if (!normalizedDow || !allowedSet.has(normalizedDow)) {
                    violations.push(
                        `${entryLabel}: "${String(entry?.dayOfWeek || 'Unspecified')}" is not allowed for ${scheduleLabel}`
                    );
                }

                if (entry?.date !== undefined && entry?.date !== null && String(entry.date).trim() !== '') {
                    const dayKey = toUtcDayKey(entry.date);
                    if (!dayKey) {
                        violations.push(`${entryLabel}: invalid schedule date`);
                        return;
                    }
                    if (!isDateOnCourseScheduleDay(scheduleDays, dayKey)) {
                        const dowIdx = getUtcDayOfWeek(dayKey);
                        const actualDay = dowIdx !== null ? DAY_NAMES[dowIdx] : dayKey;
                        violations.push(
                            `${entryLabel}: date ${dayKey} (${actualDay}) does not match course tag days ${scheduleLabel}`
                        );
                    } else if (normalizedDow) {
                        const dowIdx = getUtcDayOfWeek(dayKey);
                        const actualDay = dowIdx !== null ? DAY_NAMES[dowIdx] : null;
                        if (actualDay && actualDay !== normalizedDow) {
                            violations.push(
                                `${entryLabel}: date ${dayKey} is a ${actualDay}, which does not match selected day "${normalizedDow}"`
                            );
                        }
                    }

                    if (startKey && dayKey < startKey) {
                        violations.push(
                            `${entryLabel}: date ${dayKey} is earlier than course start date (${startKey})`
                        );
                    }
                    if (endKey && dayKey > endKey) {
                        violations.push(
                            `${entryLabel}: date ${dayKey} is later than course end date (${endKey})`
                        );
                    }
                }
            });
        });
    });

    if (totalModules === 0) {
        violations.push(
            `Curriculum must contain at least one module with a scheduled day entry on ${scheduleLabel}`
        );
    }

    if (violations.length > 0) {
        return {
            ok: false,
            message: `Curriculum must match course tag days (${scheduleLabel}): ${violations[0]}`,
            violations,
        };
    }

    return { ok: true, violations: [] };
}

/**
 * Computes attendance performance metrics aligned with a course's tag days (MWF / TTS / Daily)
 * and start/end date bounds. Off-schedule records are excluded when scheduleDays/dates are configured.
 */
export function computeCourseAttendancePerformance(
    course: CourseScheduleDates | null | undefined,
    studentIds: string[],
    allRecords: Array<{ student: unknown; status: string; date?: Date | string }>,
    upToDate: Date | string = new Date()
): CourseAttendancePerformanceSummary {
    const scheduleDays = normalizeCourseScheduleDays(course?.scheduleDays);
    const scheduleDaysLabel = scheduleDays ? SCHEDULE_DAY_LABELS[scheduleDays] : null;
    const startKey = toUtcDayKey(course?.startDate);
    const endKey = toUtcDayKey(course?.endDate);
    const refKey = toUtcDayKey(upToDate) || new Date().toISOString().slice(0, 10);

    // Filter records to valid scheduled days within the elapsed course window [startDate, min(upToDate, endDate)]
    const validRecords = (allRecords || []).filter((r) => {
        const dayKey = toUtcDayKey(r.date);
        if (!dayKey) return !scheduleDays && !startKey && !endKey;
        if (dayKey > refKey) return false;
        if (startKey && dayKey < startKey) return false;
        if (endKey && dayKey > endKey) return false;
        if (scheduleDays && !isDateOnCourseScheduleDay(scheduleDays, dayKey)) return false;
        return true;
    });

    const conductedDayKeys = new Set<string>();
    validRecords.forEach((r) => {
        const key = toUtcDayKey(r.date);
        if (key) conductedDayKeys.add(key);
    });

    const expectedScheduledSessions = countScheduledCourseSessions(course, upToDate);

    const studentStats: StudentAttendancePerformance[] = studentIds.map((sid) => {
        const studentRecords = validRecords.filter((r) => String(r.student) === sid);
        if (studentRecords.length === 0) {
            return {
                sid,
                percentage: null,
                hasRecords: false,
                totalSessions: 0,
                present: 0,
                absent: 0,
                late: 0,
                excused: 0,
                standing: 'No Records',
            };
        }
        const present = studentRecords.filter((r) => r.status === 'present').length;
        const absent = studentRecords.filter((r) => r.status === 'absent').length;
        const late = studentRecords.filter((r) => r.status === 'late').length;
        const excused = studentRecords.filter((r) => r.status === 'excused').length;
        const percentage = Math.round((present / studentRecords.length) * 100);
        return {
            sid,
            percentage,
            hasRecords: true,
            totalSessions: studentRecords.length,
            present,
            absent,
            late,
            excused,
            standing: classifyAttendanceStanding(percentage),
        };
    });

    const withRecords = studentStats.filter((s) => s.hasRecords && s.percentage !== null);
    const avgAttendance =
        withRecords.length > 0
            ? `${Math.round(withRecords.reduce((acc, s) => acc + (s.percentage || 0), 0) / withRecords.length)}%`
            : 'N/A';
    const atRiskCount = withRecords.filter((s) => (s.percentage ?? 100) < 75).length;

    return {
        scheduleDays,
        scheduleDaysLabel,
        expectedScheduledSessions,
        conductedScheduledSessions: conductedDayKeys.size,
        totalRecordsCounted: validRecords.length,
        studentStats,
        avgAttendance,
        atRiskCount,
        hasRecords: validRecords.length > 0,
    };
}
