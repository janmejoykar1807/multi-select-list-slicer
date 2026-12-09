/*
 *  Multi Select List Slicer for Power BI
 *  Copyright (c) 2026 Janmejoy Kar. All rights reserved. See LICENSE.
 */
/*
 *  Matching engine: decides which data rows a set of tokens selects.
 *  Pure functions only (no Power BI dependencies), so the logic can be unit tested.
 */
"use strict";

import { Token } from "./parser";

export type MatchMode = "contains" | "exact" | "startsWith" | "endsWith";
export type CellValue = string | number | boolean | Date | null | undefined;

export interface MatchOptions {
    mode: MatchMode;
    caseSensitive: boolean;
    /** When true, quoted tokens always match the whole value */
    quotedIsExact: boolean;
}

export type Predicate = (value: string) => boolean;

const REGEX_SPECIAL = /[.+^${}()|[\]\\/-]/;

/** Converts a wildcard pattern (* and ?) to an anchored RegExp. \* and \? are literals. */
export function wildcardToRegExp(pattern: string, caseSensitive: boolean): RegExp {
    let src = "^";
    for (let i = 0; i < pattern.length; i++) {
        const c = pattern[i];
        if (c === "\\" && i + 1 < pattern.length && (pattern[i + 1] === "*" || pattern[i + 1] === "?")) {
            src += "\\" + pattern[i + 1];
            i++;
        } else if (c === "*") {
            src += "[\\s\\S]*";
        } else if (c === "?") {
            src += "[\\s\\S]";
        } else if (REGEX_SPECIAL.test(c)) {
            src += "\\" + c;
        } else {
            src += c;
        }
    }
    src += "$";
    return new RegExp(src, caseSensitive ? "" : "i");
}

function unescapeLiteral(s: string): string {
    return s.replace(/\\([*?])/g, "$1");
}

export function buildPredicate(token: Token, o: MatchOptions): Predicate {
    if (token.isWildcard) {
        const re = wildcardToRegExp(token.text, o.caseSensitive);
        return (v) => re.test(v);
    }
    const needleRaw = unescapeLiteral(token.text);
    const needle = o.caseSensitive ? needleRaw : needleRaw.toLowerCase();
    const mode: MatchMode = token.quoted && o.quotedIsExact ? "exact" : o.mode;
    const norm = (v: string) => (o.caseSensitive ? v : v.toLowerCase());
    switch (mode) {
        case "exact": return (v) => norm(v) === needle;
        case "startsWith": return (v) => norm(v).startsWith(needle);
        case "endsWith": return (v) => norm(v).endsWith(needle);
        default: return (v) => norm(v).indexOf(needle) !== -1;
    }
}

/** Converts a cell value to the text the user would see / paste. */
export function cellToText(v: CellValue): string {
    if (v === null || v === undefined) return "";
    if (v instanceof Date) return isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
    return String(v);
}

export interface MatchResult {
    /** Indexes of rows selected by at least one token */
    matchedRows: number[];
    /** Number of distinct rows each token matched (same order as tokens) */
    tokenHits: number[];
}

/**
 * rows: each row is one distinct combination of the bound fields.
 * A row is matched when ANY token matches ANY of its field values.
 */
export function matchRows(rows: CellValue[][], tokens: Token[], o: MatchOptions): MatchResult {
    const preds = tokens.map((t) => buildPredicate(t, o));
    const tokenHits = new Array<number>(tokens.length).fill(0);
    const matchedRows: number[] = [];
    // cache text conversion once per row
    for (let r = 0; r < rows.length; r++) {
        const texts = rows[r].map(cellToText);
        let rowMatched = false;
        for (let t = 0; t < preds.length; t++) {
            const p = preds[t];
            for (let c = 0; c < texts.length; c++) {
                if (p(texts[c])) {
                    tokenHits[t]++;
                    rowMatched = true;
                    break;
                }
            }
        }
        if (rowMatched) matchedRows.push(r);
    }
    return { matchedRows, tokenHits };
}
