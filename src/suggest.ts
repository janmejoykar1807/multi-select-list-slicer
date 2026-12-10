/*
 *  Multi Select List Slicer for Power BI
 *  Copyright (c) 2026 Janmejoy Kar. All rights reserved. See LICENSE.
 *
 *  Type-ahead suggestions: ranks the field values closest to what the user is typing.
 *  Pure functions only (no Power BI dependencies), so the ranking can be unit tested.
 *
 *  Ranking tiers (best first):
 *    0  exact match
 *    1  starts with the typed text
 *    2  a word inside the value starts with the typed text (after space - _ / . ,)
 *    3  contains the typed text anywhere
 *    4  close spelling (edit distance 1 for short text, 2 for 5+ characters)
 *  Inside a tier: shorter values first, then alphabetical.
 */
"use strict";

export interface SuggestValue {
    text: string;
    /** Display name of the field the value comes from */
    field: string;
}

export interface Suggestion extends SuggestValue {
    tier: number;
    /** Highlight range inside text; start = -1 when nothing to highlight (fuzzy match) */
    start: number;
    end: number;
}

export interface SuggestOptions {
    caseSensitive: boolean;
    max: number;
    /** Values (lower-cased unless caseSensitive) that are already chosen */
    exclude?: Set<string>;
}

const WORD_BREAK = /[\s\-_/.,]/;

/** Levenshtein distance with an early exit once it exceeds `limit`. */
export function editDistance(a: string, b: string, limit: number): number {
    if (Math.abs(a.length - b.length) > limit) return limit + 1;
    let prev = new Array<number>(b.length + 1);
    let cur = new Array<number>(b.length + 1);
    for (let j = 0; j <= b.length; j++) prev[j] = j;
    for (let i = 1; i <= a.length; i++) {
        cur[0] = i;
        let rowMin = cur[0];
        for (let j = 1; j <= b.length; j++) {
            const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
            cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
            if (cur[j] < rowMin) rowMin = cur[j];
        }
        if (rowMin > limit) return limit + 1;
        const t = prev; prev = cur; cur = t;
    }
    return prev[b.length];
}

function wordStartIndex(hay: string, needle: string): number {
    let from = 0;
    for (;;) {
        const i = hay.indexOf(needle, from);
        if (i <= 0) return i === 0 ? 0 : -1;
        if (WORD_BREAK.test(hay[i - 1])) return i;
        from = i + 1;
    }
}

/** The part of the input the user is still typing: text after the last delimiter or newline. */
export function currentFragment(text: string, delimiters: RegExp = /[\n\r\t,;|]/): string {
    let i = text.length - 1;
    while (i >= 0 && !delimiters.test(text[i])) i--;
    return text.substring(i + 1).replace(/^\s*["'“‘]?/, "").trimEnd();
}

export function getSuggestions(values: SuggestValue[], query: string, o: SuggestOptions): Suggestion[] {
    const q = o.caseSensitive ? query : query.toLowerCase();
    if (!q.length) return [];
    const fuzzyLimit = q.length >= 5 ? 2 : 1;
    const useFuzzy = q.length >= 3;
    const found: Suggestion[] = [];
    const seen = new Set<string>();

    for (const v of values) {
        if (!v.text) continue;
        const hay = o.caseSensitive ? v.text : v.text.toLowerCase();
        const key = v.field + "\u0001" + hay;
        if (seen.has(key)) continue;
        if (o.exclude && o.exclude.has(hay)) continue;

        let tier = -1;
        let start = -1;
        if (hay === q) { tier = 0; start = 0; }
        else if (hay.startsWith(q)) { tier = 1; start = 0; }
        else {
            const w = wordStartIndex(hay, q);
            if (w > 0) { tier = 2; start = w; }
            else {
                const c = hay.indexOf(q);
                if (c >= 0) { tier = 3; start = c; }
                else if (useFuzzy) {
                    // compare with the whole value and with its first q.length characters
                    const d = Math.min(
                        editDistance(q, hay, fuzzyLimit),
                        editDistance(q, hay.substring(0, q.length), fuzzyLimit)
                    );
                    if (d <= fuzzyLimit) { tier = 4 + d / 10; start = -1; }
                }
            }
        }
        if (tier < 0) continue;
        seen.add(key);
        found.push({ text: v.text, field: v.field, tier, start, end: start >= 0 ? start + q.length : -1 });
    }

    found.sort((a, b) => a.tier - b.tier || a.text.length - b.text.length || a.text.localeCompare(b.text));
    return found.slice(0, Math.max(1, o.max));
}
