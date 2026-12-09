/*
 *  Multi Select List Slicer for Power BI
 *  Copyright (c) 2026 Janmejoy Kar. All rights reserved. See LICENSE.
 */
/*
 *  Paste parser: turns raw clipboard text (Excel column, CSV, SQL IN list, etc.)
 *  into a de-duplicated list of search tokens.
 *
 *  Rules
 *  - Unquoted text splits on newline, tab, comma, semicolon and pipe.
 *  - Text inside '...', "...", “...” or ‘...’ is one token, even if it contains delimiters.
 *    A closing quote ends the token, so "A" "B" (space-separated) gives two values.
 *    A doubled quote inside a quoted value ('' or "") is a literal quote.
 *  - A list wrapped in ( ) is unwrapped (SQL IN list).
 *  - Leading/trailing whitespace is trimmed; empty tokens are dropped.
 *  - Tokens containing * or ? are wildcard patterns.
 *    Use \* or \? to search for a literal * or ?.
 */
"use strict";

export interface Token {
    /** Value shown on the chip (quotes removed, escapes kept as typed) */
    text: string;
    /** True when the token was wrapped in quotes */
    quoted: boolean;
    /** True when the token has an unescaped * or ? */
    isWildcard: boolean;
}

export interface ParseOptions {
    splitOnComma: boolean;
    splitOnSemicolon: boolean;
    splitOnPipe: boolean;
    splitOnSpace: boolean;
    caseSensitive: boolean;
}

export const DEFAULT_PARSE_OPTIONS: ParseOptions = {
    splitOnComma: true,
    splitOnSemicolon: true,
    splitOnPipe: true,
    splitOnSpace: false,
    caseSensitive: false
};

/** Opening quote -> closing quote. Curly quotes come from Outlook / Word pastes. */
const QUOTE_PAIRS: Record<string, string> = { "'": "'", "\"": "\"", "“": "”", "‘": "’" };

function isDelimiter(ch: string, o: ParseOptions): boolean {
    if (ch === "\n" || ch === "\r" || ch === "\t") return true;
    if (ch === "," && o.splitOnComma) return true;
    if (ch === ";" && o.splitOnSemicolon) return true;
    if (ch === "|" && o.splitOnPipe) return true;
    if (ch === " " && o.splitOnSpace) return true;
    return false;
}

export function hasUnescapedWildcard(s: string): boolean {
    for (let i = 0; i < s.length; i++) {
        if (s[i] === "\\") { i++; continue; }
        if (s[i] === "*" || s[i] === "?") return true;
    }
    return false;
}

export function parseInput(raw: string, options: Partial<ParseOptions> = {}): Token[] {
    const o: ParseOptions = { ...DEFAULT_PARSE_OPTIONS, ...options };
    const out: Token[] = [];
    const seen = new Set<string>();

    const push = (value: string, quoted: boolean) => {
        const text = quoted ? value : value.trim();
        if (text.length === 0) return;
        const key = (quoted ? "q:" : "u:") + (o.caseSensitive ? text : text.toLowerCase());
        if (seen.has(key)) return;
        seen.add(key);
        out.push({ text, quoted, isWildcard: hasUnescapedWildcard(text) });
    };

    // SQL-style IN list: ('A', 'B') -> 'A', 'B'
    const trimmed = raw.trim();
    if (trimmed.length > 1 && trimmed[0] === "(" && trimmed[trimmed.length - 1] === ")") {
        raw = trimmed.substring(1, trimmed.length - 1);
    }

    let i = 0;
    const n = raw.length;
    while (i < n) {
        // skip whitespace and delimiters between tokens
        while (i < n && (isDelimiter(raw[i], o) || raw[i] === " ")) i++;
        if (i >= n) break;

        const ch = raw[i];
        const closeQuote = QUOTE_PAIRS[ch];
        if (closeQuote) {
            // quoted token
            const isClose = (c: string) => c === closeQuote || (closeQuote !== ch && c === ch);
            let buf = "";
            i++;
            let closed = false;
            while (i < n) {
                if (isClose(raw[i])) {
                    if (raw[i + 1] === raw[i]) { buf += raw[i]; i += 2; continue; } // doubled quote = literal
                    closed = true;
                    i++;
                    break;
                }
                buf += raw[i];
                i++;
            }
            if (!closed) {
                // unbalanced quote: treat the opening quote as a literal character
                push(ch + buf, false);
                continue;
            }
            // A closing quote ends the value: "A" "B" is two values even without a delimiter.
            // Only text glued directly to the quote ("A"x) is kept as part of the value.
            let tail = "";
            while (i < n && !isDelimiter(raw[i], o) && raw[i] !== " " && !QUOTE_PAIRS[raw[i]]) { tail += raw[i]; i++; }
            push(buf + tail, true);
        } else {
            let buf = "";
            while (i < n && !isDelimiter(raw[i], o)) { buf += raw[i]; i++; }
            push(buf, false);
        }
    }
    return out;
}
