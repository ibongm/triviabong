// Pure logic for the admin "Obnovi točnost po kategorijama" repair - no
// Firebase/React imports, same separation as sessionStats.js /
// gameplayInsights.js.
//
// Why this exists: until 2026-12-07 the cross-tab stats merge
// (statsMerge.js) let a stale tab roll a category's `total` back below its
// `correct`, and the result synced to users/{uid}.categoryStats - so profiles
// showed e.g. 400% (12/3). The lost `total`s can't be recovered from the user
// doc itself, so they're rebuilt from the gameResults audit log instead.
//
// gameResults rows map 1:1 onto the profile's per-category counters: each
// finished SOLO round logs `category` (the same `selectedCategory ||
// 'opca_znanje'` key applyAnswer files the round's answers under),
// `questionsAnswered` and `correctAnswers`. 1v1 rows deliberately omit
// questionsAnswered/correctAnswers (see CHANGELOG), and 1v1 never fed the
// profile's categoryStats either, so skipping rows without those fields
// excludes duels for free. Known undercounts/overcounts, accepted:
//   - rounds abandoned mid-way were never logged (rebuilt total is lower);
//   - a skip-joker question is counted in questionsAnswered but never reached
//     categoryStats (rebuilt total can be at most 1 higher per skipped round).

const toMillis = (value) => {
    if (!value) return 0;
    if (typeof value.toMillis === 'function') return value.toMillis();
    if (typeof value.toDate === 'function') return value.toDate().getTime();
    if (typeof value.seconds === 'number') return value.seconds * 1000;
    return new Date(value).getTime() || 0;
};

const isCount = (n) => Number.isInteger(n) && n >= 0;

/**
 * Sums solo gameResults into { [uid]: { [category]: { total, correct } } }.
 * Rows without a uid (anonymous play), without the two counters (1v1), or
 * created before `sinceMs` (when given) are ignored. correct is clamped to
 * total per row so the result can never exceed 100%.
 */
const isUsableRow = (r, sinceMs) => {
    if (!r || !r.uid || !r.category) return false;
    if (!isCount(r.questionsAnswered) || !isCount(r.correctAnswers)) return false;
    if (sinceMs > 0) {
        const created = toMillis(r.createdAt);
        if (!created || created < sinceMs) return false;
    }
    return true;
};

export const rebuildCategoryStatsByUid = (gameResults, sinceMs = 0) => {
    const byUid = {};
    for (const r of gameResults || []) {
        if (!isUsableRow(r, sinceMs)) continue;
        const total = r.questionsAnswered;
        const correct = Math.min(r.correctAnswers, total);
        const userCats = byUid[r.uid] || (byUid[r.uid] = {});
        const cat = userCats[r.category] || (userCats[r.category] = { total: 0, correct: 0 });
        cat.total += total;
        cat.correct += correct;
    }
    return byUid;
};

/** True when any category in a categoryStats map shows more than 100%. */
export const hasImpossibleAccuracy = (categoryStats) =>
    Object.values(categoryStats || {}).some(
        (c) => c && typeof c.correct === 'number' && c.correct > (c.total || 0)
    );

/**
 * Plans the repair: the new categoryStats for each registered user, plus
 * counts for the admin's confirm prompt. A user with no logged solo rounds in
 * the window is left untouched (their logs may simply be missing, so wiping
 * a plausible profile would lose data) - unless their current stats are
 * impossible (>100%), in which case they're cleared, since nothing in them
 * can be trusted.
 */
export const planCategoryStatsRepair = (users, gameResults, sinceMs = 0) => {
    const rebuilt = rebuildCategoryStatsByUid(gameResults, sinceMs);
    const updates = [];
    let untouched = 0;
    const playersBrokenBefore = [];
    for (const u of users || []) {
        if (!u || !u.uid) continue;
        const before = u.categoryStats || {};
        const broken = hasImpossibleAccuracy(before);
        if (broken) playersBrokenBefore.push(u.displayName || u.uid);
        const after = rebuilt[u.uid] || {};
        if (Object.keys(after).length === 0 && !broken) {
            untouched += 1;
            continue;
        }
        updates.push({ uid: u.uid, displayName: u.displayName || '', before, after });
    }
    return {
        updates,
        untouched,
        playersBrokenBefore,
        roundsUsed: (gameResults || []).filter((r) => isUsableRow(r, sinceMs)).length,
    };
};
