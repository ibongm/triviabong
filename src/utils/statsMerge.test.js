import { describe, it, expect } from 'vitest';
import { mergeMonotonicStats } from './statsMerge';

describe('mergeMonotonicStats', () => {
    it('returns current (or {}) when incoming is missing/invalid', () => {
        expect(mergeMonotonicStats({ level: 5 }, null)).toEqual({ level: 5 });
        expect(mergeMonotonicStats(undefined, null)).toEqual({});
        expect(mergeMonotonicStats({ level: 5 }, 'not-an-object')).toEqual({ level: 5 });
    });

    it('takes the max of each monotonic numeric field, never regressing', () => {
        const current = { level: 5, xp: 300, coins: 10, totalGames: 20 };
        const incoming = { level: 3, xp: 999, coins: 2, totalGames: 20 };
        const merged = mergeMonotonicStats(current, incoming);
        expect(merged.level).toBe(5);
        expect(merged.xp).toBe(999);
        expect(merged.coins).toBe(10);
        expect(merged.totalGames).toBe(20);
    });

    it('treats a missing/non-numeric field as 0, not as skipping the max', () => {
        const merged = mergeMonotonicStats({ maxStreak: 7 }, { maxStreak: 'oops' });
        expect(merged.maxStreak).toBe(7);
    });

    it('unions unlockedAchievements dictionaries, incoming winning on key overlap', () => {
        const current = { unlockedAchievements: { first_blood: '2026-01-01', on_fire: '2026-01-01' } };
        const incoming = { unlockedAchievements: { on_fire: '2026-01-02', perfectionist: '2026-01-02' } };
        const merged = mergeMonotonicStats(current, incoming);
        expect(merged.unlockedAchievements).toEqual({
            first_blood: '2026-01-01',
            on_fire: '2026-01-02',
            perfectionist: '2026-01-02',
        });
    });

    it('merges per-category stats with max on total/correct, union of categories', () => {
        const current = { categoryStats: { sport: { total: 20, correct: 8 } } };
        const incoming = {
            categoryStats: {
                sport: { total: 15, correct: 12 },
                glazba: { total: 3, correct: 3 },
            },
        };
        const merged = mergeMonotonicStats(current, incoming);
        expect(merged.categoryStats).toEqual({
            sport: { total: 20, correct: 12 },
            glazba: { total: 3, correct: 3 },
        });
    });

    it('a stale tab with a lower total cannot roll total back below correct', () => {
        // Fresh tab is ahead; the stale tab's snapshot arrives via the
        // storage event. Before the fix, total came from the stale tab
        // (last-writer-wins) while correct kept the max -> 12/3 = 400%.
        const fresh = { categoryStats: { knjizevnost: { total: 15, correct: 12 } } };
        const stale = { categoryStats: { knjizevnost: { total: 3, correct: 2 } } };
        const merged = mergeMonotonicStats(fresh, stale);
        expect(merged.categoryStats.knjizevnost).toEqual({ total: 15, correct: 12 });
        expect(merged.categoryStats.knjizevnost.correct).toBeLessThanOrEqual(merged.categoryStats.knjizevnost.total);
    });

    it('drops the legacy answered/games keys the old merge stamped onto every category', () => {
        const current = { categoryStats: { sport: { total: 4, correct: 2, answered: 0, games: 0 } } };
        const incoming = { categoryStats: { sport: { total: 5, correct: 3, answered: 0, games: 0 } } };
        const merged = mergeMonotonicStats(current, incoming);
        expect(merged.categoryStats.sport).toEqual({ total: 5, correct: 3 });
    });

    it('does not touch categoryStats when neither side has any', () => {
        const merged = mergeMonotonicStats({ level: 1 }, { level: 2 });
        expect(merged.categoryStats).toBeUndefined();
    });
});
