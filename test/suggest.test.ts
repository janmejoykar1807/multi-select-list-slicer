import { getSuggestions, editDistance, currentFragment, SuggestValue } from "../src/suggest";

const vals = (xs: string[], field = "Order"): SuggestValue[] => xs.map(text => ({ text, field }));
const opts = { caseSensitive: false, max: 8 };

describe("suggestions", () => {
    const data = vals(["SO-10004", "SO-10040", "SO-10400", "PO-10004", "Acme Corp", "Contoso Ltd", "Fabrikam, Inc.", "Northwind Traders"]);

    test("prefix matches rank before contains matches", () => {
        const a = getSuggestions(data, "so-1004", opts);
        expect(a[0].text).toBe("SO-10040");                      // only direct match
        expect(a.slice(1).every(s => s.tier >= 4)).toBe(true);   // the rest are close spellings
        const r = getSuggestions(data, "10004", opts).filter(s => s.tier < 4).map(s => s.text);
        expect(r).toEqual(["PO-10004", "SO-10004"]);
    });
    test("exact match comes first", () => {
        expect(getSuggestions(data, "so-10004", opts)[0]).toMatchObject({ text: "SO-10004", tier: 0, start: 0, end: 8 });
    });
    test("word-start beats plain contains", () => {
        const d = vals(["Northwind Traders", "Tradesman"]);
        expect(getSuggestions(d, "trad", opts).map(s => s.text)).toEqual(["Tradesman", "Northwind Traders"]);
        expect(getSuggestions(vals(["Northwind Traders", "Ultratrade"]), "trad", opts).map(s => s.tier)).toEqual([2, 3]);
    });
    test("close spelling is suggested when nothing contains the text", () => {
        const r = getSuggestions(data, "contso", opts);
        expect(r[0]).toMatchObject({ text: "Contoso Ltd", start: -1 });
        expect(r[0].tier).toBeGreaterThanOrEqual(4);
    });
    test("a typo in an order number finds the nearest values", () => {
        expect(getSuggestions(data, "SO-1004", opts).map(s => s.text)).toContain("SO-10004");
    });
    test("already chosen values are left out", () => {
        const r = getSuggestions(data, "so-100", { ...opts, exclude: new Set(["so-10004"]) }).map(s => s.text);
        expect(r).not.toContain("SO-10004");
    });
    test("respects the maximum and case sensitivity", () => {
        expect(getSuggestions(data, "o", { caseSensitive: false, max: 3 }).length).toBe(3);
        expect(getSuggestions(data, "acme", { caseSensitive: true, max: 8 }).filter(s => s.tier < 4)).toEqual([]);
    });
    test("same value in two fields is shown for each field", () => {
        const d = [{ text: "Acme", field: "Customer" }, { text: "Acme", field: "Vendor" }];
        expect(getSuggestions(d, "ac", opts).map(s => s.field)).toEqual(["Customer", "Vendor"]);
    });
    test("editDistance with early exit", () => {
        expect(editDistance("kitten", "sitting", 3)).toBe(3);
        expect(editDistance("abc", "abcdef", 1)).toBe(2);
    });
    test("currentFragment returns the part still being typed", () => {
        expect(currentFragment("SO-1, SO-2, so-3")).toBe("so-3");
        expect(currentFragment("A\nB\n'Fab")).toBe("Fab");
        expect(currentFragment("A, ")).toBe("");
    });
    test("30k values stay fast", () => {
        const big = vals(Array.from({ length: 30000 }, (_, i) => `ITEM-${i}`));
        const t0 = Date.now();
        getSuggestions(big, "itme-123", opts);
        expect(Date.now() - t0).toBeLessThan(1500);
    });
});
