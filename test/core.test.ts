import { parseInput } from "../src/parser";
import { matchRows, wildcardToRegExp, MatchOptions } from "../src/matcher";
import { buildBasicFilter, buildTupleFilter, coerceToColumnType } from "../src/filterBuilder";

const col = (q: string, type: object = { text: true }) => ({ displayName: q, queryName: q, type } as never);
const opts = (o: Partial<MatchOptions> = {}): MatchOptions => ({ mode: "contains", caseSensitive: false, quotedIsExact: true, ...o });

describe("parseInput", () => {
    test("Excel column (newlines, CRLF)", () => {
        expect(parseInput("A100\r\nA200\r\n\r\nA300\r\n").map(t => t.text)).toEqual(["A100", "A200", "A300"]);
    });
    test("Excel block (tabs)", () => {
        expect(parseInput("A\tB\nC\tD").map(t => t.text)).toEqual(["A", "B", "C", "D"]);
    });
    test("SQL IN list with single quotes", () => {
        expect(parseInput("('SO-001', 'SO-002','O''Brien')").map(x => x.text)).toEqual(["SO-001", "SO-002", "O'Brien"]);
    });
    test("quoted values keep delimiters", () => {
        const t = parseInput(`"Acme, Inc.", 'Bolt; Co', plain`);
        expect(t.map(x => [x.text, x.quoted])).toEqual([["Acme, Inc.", true], ["Bolt; Co", true], ["plain", false]]);
    });
    test("space-separated quoted values split even with space splitting off", () => {
        expect(parseInput('"SO-10001" "SO-10002"').map(t => [t.text, t.quoted])).toEqual([["SO-10001", true], ["SO-10002", true]]);
        expect(parseInput("'A''s' 'B'").map(t => t.text)).toEqual(["A's", "B"]);
    });
    test("curly quotes from Outlook/Word", () => {
        expect(parseInput("\u201CSO-10001\u201D \u201CAcme, Inc.\u201D").map(t => t.text)).toEqual(["SO-10001", "Acme, Inc."]);
    });
    test("de-duplicates case-insensitively", () => {
        expect(parseInput("abc\nABC\nabc ").length).toBe(1);
    });
    test("wildcard detection and escaping", () => {
        const t = parseInput("SO-0*\nA?C\nliteral\\*star");
        expect(t.map(x => x.isWildcard)).toEqual([true, true, false]);
    });
    test("unbalanced quote treated as text", () => {
        expect(parseInput("'abc").map(t => t.text)).toEqual(["'abc"]);
    });
    test("split on space only when enabled", () => {
        expect(parseInput("a b").length).toBe(1);
        expect(parseInput("a b", { splitOnSpace: true }).length).toBe(2);
    });
});

describe("matching", () => {
    const rows = [["SO-0012", "Acme"], ["SO-0020", "Bolt Co"], ["PO-0012", "acme east"], ["X*Y", "Star"]];
    test("contains, case-insensitive, any field", () => {
        const r = matchRows(rows, parseInput("acme"), opts());
        expect(r.matchedRows).toEqual([0, 2]);
        expect(r.tokenHits).toEqual([2]);
    });
    test("exact via quotes", () => {
        expect(matchRows(rows, parseInput("'Acme'"), opts()).matchedRows).toEqual([0]);
    });
    test("wildcard full match", () => {
        expect(matchRows(rows, parseInput("SO-00?2"), opts()).matchedRows).toEqual([0]);
        expect(matchRows(rows, parseInput("*0012"), opts()).matchedRows).toEqual([0, 2]);
    });
    test("escaped wildcard is literal", () => {
        expect(matchRows(rows, parseInput("X\\*Y"), opts({ mode: "exact" })).matchedRows).toEqual([3]);
    });
    test("starts/ends with", () => {
        expect(matchRows(rows, parseInput("PO"), opts({ mode: "startsWith" })).matchedRows).toEqual([2]);
        expect(matchRows(rows, parseInput("co"), opts({ mode: "endsWith" })).matchedRows).toEqual([1]);
    });
    test("not found has zero hits", () => {
        expect(matchRows(rows, parseInput("zzz\nacme"), opts()).tokenHits).toEqual([0, 2]);
    });
    test("case sensitive", () => {
        expect(matchRows(rows, parseInput("acme"), opts({ caseSensitive: true })).matchedRows).toEqual([2]);
    });
    test("regex specials are escaped", () => {
        expect(wildcardToRegExp("a.b*", false).test("axb1")).toBe(false);
        expect(wildcardToRegExp("a.b*", false).test("a.b1")).toBe(true);
    });
    test("30k rows x 500 tokens runs fast", () => {
        const big = Array.from({ length: 30000 }, (_, i) => [`ITEM-${i}`]);
        const toks = parseInput(Array.from({ length: 500 }, (_, i) => `ITEM-${i * 7}`).join("\n"));
        const t0 = Date.now();
        matchRows(big, toks, opts({ mode: "exact" }));
        expect(Date.now() - t0).toBeLessThan(5000);
    });
});

describe("filters", () => {
    test("basic In filter with dedupe and target from queryName", () => {
        const f = buildBasicFilter(col("Sales.Order"), ["A", "A", "B", null], false);
        expect(f.operator).toBe("In");
        expect(f.values).toEqual(["A", "B"]);
        expect(f.target).toEqual({ table: "Sales", column: "Order" });
    });
    test("NotIn for exclude", () => {
        expect(buildBasicFilter(col("T.C"), ["A"], true).operator).toBe("NotIn");
    });
    test("tuple filter over two fields", () => {
        const f = buildTupleFilter([col("T.A"), col("T.B")], [["x", 1], ["y", 2]]);
        expect(f.operator).toBe("In");
        expect(f.values).toEqual([[{ value: "x" }, { value: 1 }], [{ value: "y" }, { value: 2 }]]);
    });
    test("coerce numeric text", () => {
        expect(coerceToColumnType("1,200", col("T.N", { numeric: true }))).toBe(1200);
        expect(coerceToColumnType("abc", col("T.N", { integer: true }))).toBeNull();
    });
});
