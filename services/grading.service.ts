/**
 * Grading Service
 * Canonical 90/80/70/60 grading scale, result enrichment, and weighted course final-grade aggregation.
 */

export interface CourseWeightedSummary {
    courseId: string;
    courseTitle: string;
    examCount: number;
    gradedWeightage: number;
    finalPercentage: number;
    letterGrade: string;
    calculationMode: 'weighted' | 'unweighted';
    passedCount: number;
    failedCount: number;
}

export const calculateLetterGrade = (score: number, total: number = 100): string => {
    const safeTotal = Number.isFinite(total) && total > 0 ? total : 100;
    const safeScore = Number.isFinite(score) ? score : 0;
    const percentage = (safeScore / safeTotal) * 100;

    if (percentage >= 90) return 'A';
    if (percentage >= 80) return 'B';
    if (percentage >= 70) return 'C';
    if (percentage >= 60) return 'D';
    return 'F';
};

export const getGradeColor = (grade: string): string => {
    switch (grade) {
        case 'A': return 'text-green-600';
        case 'B': return 'text-blue-600';
        case 'C': return 'text-yellow-600';
        case 'D': return 'text-orange-600';
        case 'F': return 'text-red-600';
        default: return 'text-gray-600';
    }
};

export const enrichGradeRecords = (results: any[]): any[] => {
    return (Array.isArray(results) ? results : []).map((raw) => {
        const doc = raw && typeof raw.toObject === 'function' ? raw.toObject() : { ...(raw || {}) };
        const obtained = Number(doc.obtainedMarks ?? 0);
        const maxMarks = Number(doc.exam?.maxMarks ?? 0);
        const safeMax = Number.isFinite(maxMarks) && maxMarks > 0 ? maxMarks : 100;
        const pct = Number(((obtained / safeMax) * 100).toFixed(1));
        const letterGrade = calculateLetterGrade(obtained, safeMax);
        const passingMarks = doc.exam?.passingMarks !== undefined && doc.exam?.passingMarks !== null
            ? Number(doc.exam.passingMarks)
            : null;
        const passed = passingMarks !== null && Number.isFinite(passingMarks)
            ? obtained >= passingMarks
            : pct >= 60;

        return {
            ...doc,
            percentage: pct,
            letterGrade,
            passed,
            feedback: doc.feedback ?? doc.comments ?? undefined,
        };
    });
};

export const computeCourseWeightedSummaries = (results: any[]): CourseWeightedSummary[] => {
    const byCourse = new Map<string, {
        courseId: string;
        courseTitle: string;
        examCount: number;
        weightedSum: number;
        totalWeightage: number;
        unweightedObtained: number;
        unweightedMax: number;
        passedCount: number;
        failedCount: number;
    }>();

    for (const raw of Array.isArray(results) ? results : []) {
        const doc = raw && typeof raw.toObject === 'function' ? raw.toObject() : raw;
        const exam = doc?.exam;
        if (!exam) continue;

        const maxMarks = Number(exam.maxMarks);
        if (!Number.isFinite(maxMarks) || maxMarks <= 0) continue;

        const obtained = Number(doc.obtainedMarks ?? 0);
        if (!Number.isFinite(obtained)) continue;

        const courseRef = exam.course;
        const courseId = String(courseRef?._id || courseRef || 'unknown');
        const courseTitle = String(courseRef?.title || 'Course');

        let bucket = byCourse.get(courseId);
        if (!bucket) {
            bucket = {
                courseId,
                courseTitle,
                examCount: 0,
                weightedSum: 0,
                totalWeightage: 0,
                unweightedObtained: 0,
                unweightedMax: 0,
                passedCount: 0,
                failedCount: 0,
            };
            byCourse.set(courseId, bucket);
        }

        const pct = (obtained / maxMarks) * 100;
        const weightage = Number(exam.weightage);
        if (Number.isFinite(weightage) && weightage > 0) {
            bucket.weightedSum += pct * weightage;
            bucket.totalWeightage += weightage;
        }

        bucket.examCount += 1;
        bucket.unweightedObtained += obtained;
        bucket.unweightedMax += maxMarks;

        const passingMarks = exam.passingMarks !== undefined && exam.passingMarks !== null
            ? Number(exam.passingMarks)
            : null;
        const passed = passingMarks !== null && Number.isFinite(passingMarks)
            ? obtained >= passingMarks
            : pct >= 60;
        if (passed) bucket.passedCount += 1;
        else bucket.failedCount += 1;
    }

    return Array.from(byCourse.values())
        .map((b) => {
            const calculationMode: 'weighted' | 'unweighted' = b.totalWeightage > 0 ? 'weighted' : 'unweighted';
            const rawFinal = calculationMode === 'weighted'
                ? b.weightedSum / b.totalWeightage
                : (b.unweightedMax > 0 ? (b.unweightedObtained / b.unweightedMax) * 100 : 0);
            const finalPercentage = Number(rawFinal.toFixed(1));

            return {
                courseId: b.courseId,
                courseTitle: b.courseTitle,
                examCount: b.examCount,
                gradedWeightage: Number(b.totalWeightage.toFixed(1)),
                finalPercentage,
                letterGrade: calculateLetterGrade(finalPercentage, 100),
                calculationMode,
                passedCount: b.passedCount,
                failedCount: b.failedCount,
            };
        })
        .sort((a, b) => a.courseTitle.localeCompare(b.courseTitle));
};
