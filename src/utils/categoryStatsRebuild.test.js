import { describe, it, expect } from 'vitest';
import { rebuildCategoryStatsByUid, hasImpossibleAccuracy, planCategoryStatsRepair } from './categoryStatsRebuild';

const ts = (iso) => ({ toMillis: () => new Date(iso).getTime() });

describe('rebuildCategoryStatsByUid', () => {
    it('sums solo rounds per player and category', () => {
        const rows = [
            { uid: 'a', category: 'sport', questionsAnswered: 10, correctAnswers: 7, createdAt: ts('2026-09-01') },
            { uid: 'a', category: 'sport', questionsAnswered: 4, correctAnswers: 1, createdAt: ts('2026-09-02') },
            { uid: 'a', category: 'glazba', questionsAnswered: 10, correctAnswers: 10, createdAt: ts('2026-09-03') },
            { uid: 'b', category: 'sport', questionsAnswered: 3, correctAnswers: 0, createdAt: ts('2026-09-03') },
        ];
        expect(rebuildCategoryStatsByUid(rows)).toEqual({
            a: { sport: { total: 14, correct: 8 }, glazba: { total: 10, correct: 10 } },
            b: { sport: { total: 3, correct: 0 } },
        });
    });

    it('skips anonymous rows and 1v1 rows (no questionsAnswered/correctAnswers)', () => {
        const rows = [
            { uid: null, category: 'sport', questionsAnswered: 10, correctAnswers: 10 },
            { uid: 'a', category: 'sport', outcome: 'VICTORY', score: 900 },
        ];
        expect(rebuildCategoryStatsByUid(rows)).toEqual({});
    });

    it('ignores rows before the cutoff, and rows with no timestamp when a cutoff is set', () => {
        const since = new Date('2026-08-15').getTime();
        const rows = [
            { uid: 'a', category: 'sport', questionsAnswered: 10, correctAnswers: 9, createdAt: ts('2026-08-10') },
            { uid: 'a', category: 'sport', questionsAnswered: 5, correctAnswers: 2 },
            { uid: 'a', category: 'sport', questionsAnswered: 6, correctAnswers: 3, createdAt: ts('2026-08-20') },
        ];
        expect(rebuildCategoryStatsByUid(rows, since)).toEqual({ a: { sport: { total: 6, correct: 3 } } });
    });

    it('accepts plain { seconds } timestamps (cached JSON round-trip)', () => {
        const since = new Date('2026-08-15').getTime();
        const rows = [{ uid: 'a', category: 'sport', questionsAnswered: 2, correctAnswers: 1, createdAt: { seconds: Date.parse('2026-09-01') / 1000 } }];
        expect(rebuildCategoryStatsByUid(rows, since)).toEqual({ a: { sport: { total: 2, correct: 1 } } });
    });

    it('never produces correct > total', () => {
        const rows = [{ uid: 'a', category: 'sport', questionsAnswered: 3, correctAnswers: 9 }];
        expect(rebuildCategoryStatsByUid(rows)).toEqual({ a: { sport: { total: 3, correct: 3 } } });
    });
});

describe('hasImpossibleAccuracy', () => {
    it('flags any category over 100%', () => {
        expect(hasImpossibleAccuracy({ sport: { total: 3, correct: 12 } })).toBe(true);
        expect(hasImpossibleAccuracy({ sport: { total: 12, correct: 3 } })).toBe(false);
        expect(hasImpossibleAccuracy(undefined)).toBe(false);
    });
});

describe('planCategoryStatsRepair', () => {
    const users = [
        { uid: 'a', displayName: 'Ana', categoryStats: { knjizevnost: { total: 3, correct: 12 } } },
        { uid: 'b', displayName: 'Bruno', categoryStats: { sport: { total: 5, correct: 2 } } },
        { uid: 'c', displayName: 'Cvita', categoryStats: { glazba: { total: 1, correct: 4 } } },
    ];
    const rows = [
        { uid: 'a', category: 'knjizevnost', questionsAnswered: 10, correctAnswers: 6 },
        { uid: 'a', category: 'knjizevnost', questionsAnswered: 5, correctAnswers: 4 },
        { uid: 'a', category: 'sport', outcome: 'VICTORY' },
    ];

    it('rebuilds players with rounds, clears broken players without, leaves the rest alone', () => {
        const plan = planCategoryStatsRepair(users, rows);
        expect(plan.updates).toEqual([
            { uid: 'a', displayName: 'Ana', before: users[0].categoryStats, after: { knjizevnost: { total: 15, correct: 10 } } },
            { uid: 'c', displayName: 'Cvita', before: users[2].categoryStats, after: {} },
        ]);
        expect(plan.untouched).toBe(1);
        expect(plan.playersBrokenBefore).toEqual(['Ana', 'Cvita']);
        expect(plan.roundsUsed).toBe(2);
    });

    it('no rebuilt map can show more than 100%', () => {
        const plan = planCategoryStatsRepair(users, rows);
        for (const u of plan.updates) expect(hasImpossibleAccuracy(u.after)).toBe(false);
    });
});
