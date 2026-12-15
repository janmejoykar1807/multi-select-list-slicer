/** @jest-environment jsdom */
import { Visual, EMPTY_SENTINEL_TEXT } from "../src/visual";

function makeHost() {
    const applied: unknown[] = [];
    const persisted: unknown[] = [];
    const host = {
        createSelectionManager: () => ({ showContextMenu: jest.fn() }),
        applyJsonFilter: jest.fn((f: unknown, _o: string, _p: string, action: number) => applied.push({ f, action })),
        persistProperties: jest.fn((c: unknown) => persisted.push(c)),
        fetchMoreData: jest.fn(() => false),
        eventService: { renderingStarted: jest.fn(), renderingFinished: jest.fn(), renderingFailed: jest.fn((_o, e) => { throw new Error(e); }) },
        colorPalette: { isHighContrast: false, foreground: { value: "#000" }, background: { value: "#fff" }, foregroundSelected: { value: "#000" }, hyperlink: { value: "#00f" } },
        hostCapabilities: { allowInteractions: true },
        switchFocusModeState: jest.fn()
    };
    return { host, applied, persisted };
}

function dataView(cols: string[], rows: unknown[][]) {
    return {
        metadata: { columns: cols.map(c => ({ displayName: c, queryName: c, type: { text: true } })), objects: {} },
        table: { columns: cols.map(c => ({ displayName: c, queryName: c, type: { text: true } })), rows }
    };
}

function opts(dv: unknown, jsonFilters: unknown[] = []) {
    return { dataViews: [dv], viewport: { width: 300, height: 200 }, type: 2, operationKind: 0, jsonFilters } as never;
}

test("paste -> contains match -> In filter on single field", () => {
    const { host, applied } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    v.update(opts(dataView(["Sales.Order"], [["SO-0012"], ["SO-0020"], ["PO-0012"]])));
    const ta = el.querySelector("textarea") as HTMLTextAreaElement;
    ta.value = "0012\nzzz";
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    const last = applied[applied.length - 1] as { f: { operator: string; values: string[] } };
    expect(last.f.operator).toBe("In");
    expect(last.f.values).toEqual(["SO-0012", "PO-0012"]);
    expect(el.querySelectorAll(".mvps-chip").length).toBe(2);
    expect(el.querySelectorAll(".mvps-chip.not-found").length).toBe(1);
});

test("multi-field exclude -> tuple filter of complement", () => {
    const { host, applied } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    v.update(opts(dataView(["T.Id", "T.Name"], [["1", "Acme"], ["2", "Bolt"], ["3", "acme east"]])));
    (el.querySelectorAll(".mvps-seg-btn")[1] as HTMLButtonElement).click();
    const ta = el.querySelector("textarea") as HTMLTextAreaElement;
    ta.value = "acme";
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    const last = applied[applied.length - 1] as { f: { operator: string; values: unknown[][] } };
    expect(last.f.operator).toBe("In");
    expect(last.f.values).toEqual([[{ value: "2" }, { value: "Bolt" }]]);
});

test("bookmark/reset with no filter clears chips", () => {
    const { host } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    const dv = dataView(["T.C"], [["a"], ["b"]]);
    v.update(opts(dv));
    const ta = el.querySelector("textarea") as HTMLTextAreaElement;
    ta.value = "a";
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    // host echoes filter back
    v.update(opts(dv, [{ operator: "In", values: ["a"] }]));
    expect(el.querySelectorAll(".mvps-chip").length).toBe(1);
    // reset
    v.update(opts(dv, []));
    expect(el.querySelectorAll(".mvps-chip").length).toBe(0);
});

test("exact mode applies pasted values directly (no data dependency)", () => {
    const { host, applied } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    const dv = dataView(["T.C"], [["a"]]);
    (dv.metadata.objects as Record<string, unknown>)["matching"] = { mode: "exact" };
    v.update(opts(dv));
    const ta = el.querySelector("textarea") as HTMLTextAreaElement;
    ta.value = "x1\tx2";
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    const last = applied[applied.length - 1] as { f: { values: string[] } };
    expect(last.f.values).toEqual(["x1", "x2"]);
});

function withObjects(dv: ReturnType<typeof dataView>, objs: Record<string, unknown>) {
    (dv.metadata.objects as Record<string, unknown>) = objs;
    return dv;
}

test("empty state: sentinel until values entered, restored after Clear, never shown as a chip", () => {
    const { host, applied } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    const dv = withObjects(dataView(["T.C"], [["a"], ["b"]]), { emptyState: { emptyUntilSelected: true } });
    v.update(opts(dv));
    let last = applied[applied.length - 1] as { f: { values: string[] } };
    expect(last.f.values).toEqual([EMPTY_SENTINEL_TEXT]);
    expect(el.querySelector(".mvps-empty")!.textContent).toBe("Enter values to see data");
    // host echoes the sentinel back: no chips, no re-apply loop
    const n = applied.length;
    v.update(opts(dv, [last.f]));
    expect(el.querySelectorAll(".mvps-chip").length).toBe(0);
    expect(applied.length).toBe(n);
    // paste a value
    const ta = el.querySelector("textarea") as HTMLTextAreaElement;
    ta.value = "a";
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    last = applied[applied.length - 1] as { f: { values: string[] } };
    expect(last.f.values).toEqual(["a"]);
    expect(el.querySelector(".mvps-empty")).toBeNull();
    // clear -> back to empty state
    (Array.from(el.querySelectorAll("button")).find(b => b.textContent === "Clear") as HTMLButtonElement).click();
    last = applied[applied.length - 1] as { f: { values: string[] } };
    expect(last.f.values).toEqual([EMPTY_SENTINEL_TEXT]);
});

test("empty state: numeric field uses a numeric sentinel", () => {
    const { host, applied } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    const dv = withObjects(dataView(["T.N"], [[1], [2]]), { emptyState: { emptyUntilSelected: true } });
    dv.metadata.columns[0].type = { numeric: true } as never; dv.table.columns[0].type = { numeric: true } as never;
    v.update(opts(dv));
    const last = applied[applied.length - 1] as { f: { values: unknown[] } };
    expect(typeof last.f.values[0]).toBe("number");
});

test("reader switch turns the empty state on and off", () => {
    const { host, applied } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    const dv = withObjects(dataView(["T.C"], [["a"]]), { emptyState: { emptyUntilSelected: false, showReaderToggle: true } });
    v.update(opts(dv));
    expect(applied.length).toBe(0);
    const sw = el.querySelector(".mvps-switch") as HTMLButtonElement;
    expect(sw.style.display).toBe("");
    sw.click();
    expect((applied[applied.length - 1] as { f: { values: string[] } }).f.values).toEqual([EMPTY_SENTINEL_TEXT]);
    expect(sw.getAttribute("aria-checked")).toBe("true");
    sw.click();
    expect((applied[applied.length - 1] as { action: number }).action).toBe(1);
});

test("heading, description, focus-mode button and adaptive classes", () => {
    const { host } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    const dv = withObjects(dataView(["T.C"], [["a"]]), {
        header: { showHeading: true, headingText: "Find orders", showDescription: true, descriptionText: "Paste SO numbers", headingAlign: "center" }
    });
    v.update({ ...(opts(dv) as object), viewport: { width: 200, height: 120 } } as never);
    expect(el.querySelector(".mvps-heading")!.textContent).toBe("Find orders");
    expect(el.querySelector(".mvps-desc")!.textContent).toBe("Paste SO numbers");
    expect((el.querySelector(".mvps-header") as HTMLElement).style.textAlign).toBe("center");
    expect(el.classList.contains("compact")).toBe(true);
    expect(el.classList.contains("narrow")).toBe(true);
    expect(el.querySelector("textarea")!.classList.contains("resizable")).toBe(true);
    (el.querySelector(".mvps-icon-btn") as HTMLButtonElement).click();
    expect(host.switchFocusModeState).toHaveBeenCalledWith(true);
});

test("manual search: changes wait for the Search button", () => {
    const { host, applied } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    const dv = withObjects(dataView(["T.C"], [["SO-1"], ["SO-2"], ["PO-3"]]), { search: { requireSearch: true, buttonText: "Find" } });
    v.update(opts(dv));
    const btn = el.querySelector(".mvps-apply") as HTMLButtonElement;
    expect(btn.getAttribute("aria-label")).toBe("Find");
    expect(btn.querySelector("svg.mvps-apply-icon")).not.toBeNull();
    expect((btn.querySelector(".mvps-apply-label") as HTMLElement).style.display).toBe("none");
    expect(btn.style.display).toBe("");
    expect(btn.classList.contains("idle")).toBe(true);

    // paste -> chips appear, nothing applied, hint shown
    const ta = el.querySelector("textarea") as HTMLTextAreaElement;
    ta.value = "SO";
    ta.dispatchEvent(new InputEvent("input", { inputType: "insertFromPaste" }));
    expect(el.querySelectorAll(".mvps-chip").length).toBe(1);
    expect(applied.length).toBe(0);
    expect(btn.classList.contains("pending")).toBe(true);
    expect(el.querySelector(".mvps-message")!.textContent).toBe("Click Search to filter the report");

    // include/exclude also waits
    (el.querySelectorAll(".mvps-seg-btn")[1] as HTMLButtonElement).click();
    expect(applied.length).toBe(0);

    // Search applies everything at once
    btn.click();
    const last = applied[applied.length - 1] as { f: { operator: string; values: string[] } };
    expect(last.f.operator).toBe("NotIn");
    expect(last.f.values).toEqual(["SO-1", "SO-2"]);
    expect(btn.classList.contains("pending")).toBe(false);
    expect(el.querySelector(".mvps-message")!.textContent).toBe("");

    // removing a chip waits again; Clear applies immediately
    (el.querySelector(".mvps-chip-x") as HTMLButtonElement).click();
    expect(applied.length).toBe(1);
    (Array.from(el.querySelectorAll("button")).find(b => b.textContent === "Clear") as HTMLButtonElement).click();
    expect((applied[applied.length - 1] as { action: number }).action).toBe(1);
});

test("Enter key runs the search in manual mode", () => {
    const { host, applied } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    v.update(opts(withObjects(dataView(["T.C"], [["a"], ["b"]]), { search: { requireSearch: true } })));
    const ta = el.querySelector("textarea") as HTMLTextAreaElement;
    ta.value = "a";
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect((applied[applied.length - 1] as { f: { values: string[] } }).f.values).toEqual(["a"]);
});

test("automatic mode (Search button turned off) hides the button and applies on paste", () => {
    const { host, applied } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    v.update(opts(withObjects(dataView(["T.C"], [["a"], ["b"]]), { search: { requireSearch: false } })));
    expect((el.querySelector(".mvps-apply") as HTMLButtonElement).style.display).toBe("none");
    const ta = el.querySelector("textarea") as HTMLTextAreaElement;
    ta.value = "a";
    ta.dispatchEvent(new InputEvent("input", { inputType: "insertFromPaste" }));
    expect(applied.length).toBe(1);
});

test("reports saved with 1.0.x 'Apply on paste' off stay in manual mode", () => {
    const { host, applied } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    v.update(opts(withObjects(dataView(["T.C"], [["a"]]), { input: { autoApply: false } })));
    const ta = el.querySelector("textarea") as HTMLTextAreaElement;
    ta.value = "a";
    ta.dispatchEvent(new InputEvent("input", { inputType: "insertFromPaste" }));
    expect(applied.length).toBe(0);
    expect((el.querySelector(".mvps-apply") as HTMLButtonElement).getAttribute("aria-label")).toBe("Search (changes not applied yet)");
});

test("Search button can show its label next to the magnifier", () => {
    const { host } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    v.update(opts(withObjects(dataView(["T.C"], [["a"]]), { search: { requireSearch: true, showButtonText: true, buttonText: "Go" } })));
    const btn = el.querySelector(".mvps-apply") as HTMLButtonElement;
    const lab = btn.querySelector(".mvps-apply-label") as HTMLElement;
    expect(lab.textContent).toBe("Go");
    expect(lab.style.display).toBe("");
    expect(btn.classList.contains("icon-only")).toBe(false);
});

test("Search button is on by default", () => {
    const { host, applied } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    v.update(opts(dataView(["T.C"], [["a"], ["b"]])));
    expect((el.querySelector(".mvps-apply") as HTMLButtonElement).style.display).toBe("");
    const ta = el.querySelector("textarea") as HTMLTextAreaElement;
    ta.value = "a";
    ta.dispatchEvent(new InputEvent("input", { inputType: "insertFromPaste" }));
    expect(applied.length).toBe(0);
});

function typeInto(ta: HTMLTextAreaElement, text: string) {
    ta.value = text;
    ta.dispatchEvent(new InputEvent("input", { inputType: "insertText" }));
}

test("typing shows the closest values; arrow keys + Enter pick one as an exact chip", () => {
    const { host, applied } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    v.update(opts(dataView(["Sales.Customer"], [["Contoso Ltd"], ["Contoso East"], ["Fabrikam, Inc."], ["Acme"]])));
    const ta = el.querySelector("textarea") as HTMLTextAreaElement;
    typeInto(ta, "cont");
    const box = el.querySelector(".mvps-suggest") as HTMLElement;
    expect(box.style.display).toBe("");
    const items = Array.from(box.querySelectorAll(".mvps-suggest-item")).map(i => (i.querySelector(".mvps-suggest-text") as HTMLElement).textContent);
    expect(items).toEqual(["Contoso Ltd", "Contoso East"].sort((a, b) => a.length - b.length || a.localeCompare(b)));
    expect(box.querySelector(".mvps-suggest-hit")!.textContent).toBe("Cont");
    expect(ta.getAttribute("aria-expanded")).toBe("true");

    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }));
    expect(box.querySelector(".mvps-suggest-item.active")).not.toBeNull();
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    const chip = el.querySelector(".mvps-chip-text") as HTMLElement;
    expect(chip.textContent).toBe('"Contoso Ltd"');
    expect(ta.value).toBe("");
    expect(box.style.display).toBe("none");
    expect(applied.length).toBe(0); // Search button on by default: picking only stages
});

test("Enter without choosing a suggestion keeps the typed text (contains search)", () => {
    const { host, applied } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    v.update(opts(dataView(["T.C"], [["Contoso Ltd"], ["Contoso East"]])));
    const ta = el.querySelector("textarea") as HTMLTextAreaElement;
    typeInto(ta, "contoso");
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect((el.querySelector(".mvps-chip-text") as HTMLElement).textContent).toBe("contoso");
    const last = applied[applied.length - 1] as { f: { values: string[] } };
    expect(last.f.values.sort()).toEqual(["Contoso East", "Contoso Ltd"]);
});

test("clicking a suggestion adds it; misspellings get a close match; Escape closes", () => {
    const { host } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    v.update(opts(dataView(["T.Id", "T.Name"], [["SO-1", "Northwind Traders"], ["SO-2", "Fabrikam"]])));
    const ta = el.querySelector("textarea") as HTMLTextAreaElement;
    typeInto(ta, "fabrkam");
    const box = el.querySelector(".mvps-suggest") as HTMLElement;
    const first = box.querySelector(".mvps-suggest-item") as HTMLElement;
    expect(first.querySelector(".mvps-suggest-near")).not.toBeNull();
    expect(first.querySelector(".mvps-suggest-field")!.textContent).toBe("T.Name");
    first.click();
    expect((el.querySelector(".mvps-chip-text") as HTMLElement).textContent).toBe('"Fabrikam"');

    typeInto(ta, "north");
    expect(box.style.display).toBe("");
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(box.style.display).toBe("none");
});

test("suggestions can be turned off", () => {
    const { host } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    v.update(opts(withObjects(dataView(["T.C"], [["Contoso"]]), { input: { showSuggestions: false } })));
    const ta = el.querySelector("textarea") as HTMLTextAreaElement;
    typeInto(ta, "con");
    expect((el.querySelector(".mvps-suggest") as HTMLElement).style.display).toBe("none");
});

test("Search button colors and Include/Exclude text size and color can be customized", () => {
    const { host } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    v.update(opts(withObjects(dataView(["T.C"], [["a"]]), {
        search: { buttonColor: { solid: { color: "#107C10" } }, iconColor: { solid: { color: "#000000" } } },
        display: { modeFontSize: 15, modeColor: { solid: { color: "#8764B8" } } }
    })));
    expect(el.style.getPropertyValue("--mvps-search-bg")).toBe("#107C10");
    expect(el.style.getPropertyValue("--mvps-search-fg")).toBe("#000000");
    expect(el.style.getPropertyValue("--mvps-mode-font-size")).toBe("15px");
    expect(el.style.getPropertyValue("--mvps-mode-color")).toBe("#8764B8");
});

test("defaults keep the Power BI blue and 11px toggle text", () => {
    const { host } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    v.update(opts(dataView(["T.C"], [["a"]])));
    expect(el.style.getPropertyValue("--mvps-search-bg")).toBe("#118DFF");
    expect(el.style.getPropertyValue("--mvps-search-fg")).toBe("#FFFFFF");
    expect(el.style.getPropertyValue("--mvps-mode-font-size")).toBe("11px");
});

test("Search button and Include/Exclude follow Accent color until set", () => {
    const { host } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    v.update(opts(withObjects(dataView(["T.C"], [["a"]]), { display: { accentColor: { solid: { color: "#107C10" } } } })));
    expect(el.style.getPropertyValue("--mvps-accent")).toBe("#107C10");
    expect(el.style.getPropertyValue("--mvps-search-bg")).toBe("#107C10");
    expect(el.style.getPropertyValue("--mvps-mode-color")).toBe("#107C10");
    // the format pane shows the inherited color
    const model = v.getFormattingModel() as unknown as { cards: { uid: string; groups: { slices: { uid: string; control: { properties: { value: { value: string } } } }[] }[] }[] };
    const all = JSON.stringify(model);
    expect(all).toContain("#107C10");

    // an explicit color wins over the accent
    v.update(opts(withObjects(dataView(["T.C"], [["a"]]), {
        display: { accentColor: { solid: { color: "#107C10" } } },
        search: { buttonColor: { solid: { color: "#D13438" } } }
    })));
    expect(el.style.getPropertyValue("--mvps-search-bg")).toBe("#D13438");
    expect(el.style.getPropertyValue("--mvps-mode-color")).toBe("#107C10");
});

test("suggestion list opens in the slicer's layout, between the input and the chips", () => {
    const { host } = makeHost();
    const el = document.createElement("div");
    const v = new Visual({ element: el, host } as never);
    v.update(opts(dataView(["T.C"], Array.from({ length: 12 }, (_, i) => [`SO-${100 + i}`]))));
    const ta = el.querySelector("textarea") as HTMLTextAreaElement;
    ta.value = "SO-1";
    ta.dispatchEvent(new InputEvent("input", { inputType: "insertText" }));
    const box = el.querySelector(".mvps-suggest") as HTMLElement;
    expect(box.parentElement).toBe(el);
    expect((box.previousElementSibling as HTMLElement).classList.contains("mvps-input-row")).toBe(true);
    expect((box.nextElementSibling as HTMLElement).classList.contains("mvps-chips")).toBe(true);
    expect(box.querySelectorAll(".mvps-suggest-item").length).toBe(8);
    expect(el.classList.contains("suggesting")).toBe(true);
    ta.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    expect(el.classList.contains("suggesting")).toBe(false);
});
