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
