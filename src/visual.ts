/*
 *  Multi Select List Slicer for Power BI
 *
 *  Paste a list of values (Excel column, CSV, SQL IN list, 'quoted' strings) and
 *  filter the report on one or more fields using contains / exact / starts-with /
 *  ends-with / wildcard matching, in Include or Exclude mode.
 *
 *  Copyright (c) 2026 Janmejoy Kar. All rights reserved. See LICENSE.
 */
"use strict";

import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";
import { IFilter, IBasicFilter, ITupleFilter } from "powerbi-models";
import "./../style/visual.less";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import FilterAction = powerbi.FilterAction;
import DataViewMetadataColumn = powerbi.DataViewMetadataColumn;

import { VisualFormattingSettingsModel, readState, DEFAULT_SEARCH_TEXT } from "./settings";
import { parseInput, Token, ParseOptions } from "./parser";
import { matchRows, MatchOptions, MatchMode, CellValue, MatchResult, cellToText } from "./matcher";
import { buildBasicFilter, buildTupleFilter, coerceToColumnType } from "./filterBuilder";
import { getSuggestions, currentFragment, Suggestion, SuggestValue } from "./suggest";

/**
 * "Show no data until values are entered" applies a filter on a value that
 * cannot exist in the data, so every other visual renders empty.
 */
export const EMPTY_SENTINEL_TEXT = "__MSLS_NO_SELECTION__";
export const EMPTY_SENTINEL_NUMBER = -987654321.123;
export const EMPTY_SENTINEL_DATE = "1753-01-01T00:00:00.000Z";

export function isSentinelFilter(f: IFilter | undefined): boolean {
    const vals = f ? (f as unknown as { values?: unknown[] }).values : undefined;
    if (!vals || vals.length !== 1) return false;
    const v = vals[0];
    return v === EMPTY_SENTINEL_TEXT || v === EMPTY_SENTINEL_NUMBER || v === EMPTY_SENTINEL_DATE;
}

const MAX_FETCH_ROUNDS = 50;

/** Stable signature of a filter, used to detect bookmark / "reset" changes. */
export function filterSignature(f: IFilter | undefined): string {
    if (!f) return "";
    const anyF = f as unknown as { operator?: string; values?: unknown[] };
    const vals = (anyF.values || []).map((v) => JSON.stringify(v)).sort();
    return (anyF.operator || "") + "|" + vals.join(",");
}

export class Visual implements IVisual {
    private host: IVisualHost;
    private selectionManager: ISelectionManager;
    private formattingSettingsService: FormattingSettingsService;
    private settings: VisualFormattingSettingsModel = new VisualFormattingSettingsModel();

    // DOM
    private root: HTMLElement;
    private headerEl: HTMLElement;
    private headingEl: HTMLElement;
    private descEl: HTMLElement;
    private expandBtn: HTMLButtonElement;
    private emptyToggle: HTMLButtonElement;
    private toolbar: HTMLElement;
    private includeBtn: HTMLButtonElement;
    private excludeBtn: HTMLButtonElement;
    private summary: HTMLElement;
    private clearBtn: HTMLButtonElement;
    private input: HTMLTextAreaElement;
    private applyBtn: HTMLButtonElement;
    private applyLabel: HTMLSpanElement;
    private suggestBox: HTMLElement;
    private chips: HTMLElement;
    private footer: HTMLElement;
    private removeNotFoundBtn: HTMLButtonElement;
    private message: HTMLElement;

    // State
    private initialized = false;
    private tokens: Token[] = [];
    private exclude = false;
    private dirty = false;
    private lastSignature = "";
    private columns: DataViewMetadataColumn[] = [];
    private rows: CellValue[][] = [];
    private moreDataAvailable = false;
    private fetchRounds = 0;
    private loadingMore = false;
    private pendingApply = false;
    private match: MatchResult = { matchedRows: [], tokenHits: [] };
    private viewport: powerbi.IViewport = { width: 0, height: 0 };
    private isInFocus = false;
    /** Reader's choice from the in-visual switch; null = use the format pane setting */
    private readerEmpty: boolean | null = null;
    /** Reports saved with 1.0.x and "Apply on paste" off keep their Apply-button behaviour */
    private legacyManual = false;
    /** Type-ahead state */
    private suggestValues: SuggestValue[] = [];
    private suggestions: Suggestion[] = [];
    private activeSuggestion = -1;
    private static instanceCount = 0;
    private readonly uid = ++Visual.instanceCount;

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.selectionManager = this.host.createSelectionManager();
        this.formattingSettingsService = new FormattingSettingsService();
        this.root = options.element;
        this.root.classList.add("mvps");
        this.buildDom();

        this.root.addEventListener("contextmenu", (e: MouseEvent) => {
            this.selectionManager.showContextMenu({}, { x: e.clientX, y: e.clientY });
            e.preventDefault();
        });
    }

    // ---------------------------------------------------------------- DOM

    private el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement): HTMLElementTagNameMap[K] {
        const e = document.createElement(tag);
        if (cls) e.className = cls;
        if (parent) parent.appendChild(e);
        return e;
    }

    private buildDom(): void {
        this.headerEl = this.el("div", "mvps-header", this.root);
        this.headingEl = this.el("div", "mvps-heading", this.headerEl);
        this.headingEl.setAttribute("role", "heading");
        this.headingEl.setAttribute("aria-level", "2");
        this.descEl = this.el("div", "mvps-desc", this.headerEl);

        this.toolbar = this.el("div", "mvps-toolbar", this.root);

        const seg = this.el("div", "mvps-seg", this.toolbar);
        seg.setAttribute("role", "radiogroup");
        seg.setAttribute("aria-label", "Filter mode");
        this.includeBtn = this.el("button", "mvps-seg-btn", seg);
        this.includeBtn.textContent = "Include";
        this.includeBtn.setAttribute("role", "radio");
        this.excludeBtn = this.el("button", "mvps-seg-btn", seg);
        this.excludeBtn.textContent = "Exclude";
        this.excludeBtn.setAttribute("role", "radio");
        this.includeBtn.addEventListener("click", () => this.setExclude(false));
        this.excludeBtn.addEventListener("click", () => this.setExclude(true));

        this.summary = this.el("span", "mvps-summary", this.toolbar);
        this.summary.setAttribute("aria-live", "polite");

        this.clearBtn = this.el("button", "mvps-link", this.toolbar);
        this.clearBtn.textContent = "Clear";
        this.clearBtn.setAttribute("aria-label", "Clear all values");
        this.clearBtn.addEventListener("click", () => {
            this.tokens = [];
            this.input.value = "";
            this.commit(true);
        });

        this.expandBtn = this.el("button", "mvps-icon-btn", this.toolbar);
        this.expandBtn.textContent = "\u2922";
        this.expandBtn.title = "Expand (focus mode)";
        this.expandBtn.setAttribute("aria-label", "Expand slicer to focus mode");
        this.expandBtn.addEventListener("click", () => this.host.switchFocusModeState(true));

        const inputRow = this.el("div", "mvps-input-row", this.root);
        this.input = this.el("textarea", "mvps-input", inputRow);
        this.input.rows = 1;
        this.input.setAttribute("aria-label", "Values to filter");
        this.input.addEventListener("input", (e: Event) => {
            // fires after the pasted text is inserted, so it can be tokenized right away
            if ((e as InputEvent).inputType === "insertFromPaste") {
                this.closeSuggestions();
                this.consumeInput(!this.isManual());
            } else {
                this.updateSuggestions();
            }
        });
        this.input.addEventListener("blur", () => this.closeSuggestions());
        this.input.addEventListener("keydown", (e: KeyboardEvent) => {
            const open = this.suggestions.length > 0;
            if (open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
                e.preventDefault();
                const n = this.suggestions.length;
                this.activeSuggestion = e.key === "ArrowDown"
                    ? (this.activeSuggestion + 1) % n
                    : (this.activeSuggestion <= 0 ? n - 1 : this.activeSuggestion - 1);
                this.renderSuggestions();
                return;
            }
            if (open && e.key === "Escape") {
                e.preventDefault();
                this.closeSuggestions();
                return;
            }
            if (open && e.key === "Enter" && !e.shiftKey && this.activeSuggestion >= 0) {
                e.preventDefault();
                this.pickSuggestion(this.suggestions[this.activeSuggestion]);
                return;
            }
            if (e.key === "Enter" && !e.shiftKey) {
                this.closeSuggestions();
                e.preventDefault();
                this.consumeInput(true);
            } else if (e.key === "Backspace" && this.input.value === "" && this.tokens.length) {
                this.tokens.pop();
                this.commit(!this.isManual());
            }
        });

        this.applyBtn = this.el("button", "mvps-apply", inputRow);
        this.applyBtn.appendChild(this.magnifierIcon());
        this.applyLabel = this.el("span", "mvps-apply-label", this.applyBtn);
        this.applyLabel.textContent = DEFAULT_SEARCH_TEXT;
        this.applyBtn.addEventListener("click", () => {
            this.closeSuggestions();
            this.consumeInput(true);
        });

        this.suggestBox = this.el("div", "mvps-suggest", this.root);
        this.suggestBox.id = `mvps-suggest-${this.uid}`;
        this.suggestBox.setAttribute("role", "listbox");
        this.suggestBox.style.display = "none";
        // keep focus in the input while clicking a suggestion
        this.suggestBox.addEventListener("mousedown", (e: MouseEvent) => e.preventDefault());
        this.input.setAttribute("role", "combobox");
        this.input.setAttribute("aria-autocomplete", "list");
        this.input.setAttribute("aria-controls", this.suggestBox.id);
        this.input.setAttribute("aria-expanded", "false");

        this.chips = this.el("div", "mvps-chips", this.root);
        this.chips.setAttribute("role", "list");

        this.footer = this.el("div", "mvps-footer", this.root);
        this.emptyToggle = this.el("button", "mvps-switch", this.footer);
        this.emptyToggle.setAttribute("role", "switch");
        this.emptyToggle.title = "When on, other visuals show no data until you enter values";
        this.emptyToggle.addEventListener("click", () => {
            this.readerEmpty = !this.isEmptyUntilSelected();
            if (!this.tokens.length) this.applyFilter();
            this.render();
        });
        this.message = this.el("span", "mvps-message", this.footer);
        this.removeNotFoundBtn = this.el("button", "mvps-link", this.footer);
        this.removeNotFoundBtn.textContent = "Remove not found";
        this.removeNotFoundBtn.addEventListener("click", () => {
            this.tokens = this.tokens.filter((_t, i) => (this.match.tokenHits[i] || 0) > 0);
            this.commit(!this.isManual());
        });
    }

    /**
     * The Search button color and the Include/Exclude selected color follow the Accent color
     * until the author sets them. The format pane then shows the inherited color too.
     */
    private inheritAccent(dv: powerbi.DataView | undefined): void {
        const objs = dv && dv.metadata && dv.metadata.objects;
        const accent = this.settings.display.accentColor.value.value;
        const searchObj = objs && objs["search"];
        const displayObj = objs && objs["display"];
        if (!(searchObj && searchObj["buttonColor"] !== undefined)) {
            this.settings.search.buttonColor.value = { value: accent };
        }
        if (!(displayObj && displayObj["modeColor"] !== undefined)) {
            this.settings.display.modeColor.value = { value: accent };
        }
    }

    /** Magnifying-glass icon for the Search button (built with DOM APIs, no markup strings). */
    private magnifierIcon(): SVGSVGElement {
        const ns = "http://www.w3.org/2000/svg";
        const svg = document.createElementNS(ns, "svg");
        svg.setAttribute("viewBox", "0 0 16 16");
        svg.setAttribute("aria-hidden", "true");
        svg.setAttribute("focusable", "false");
        svg.setAttribute("class", "mvps-apply-icon");
        const circle = document.createElementNS(ns, "circle");
        circle.setAttribute("cx", "6.5");
        circle.setAttribute("cy", "6.5");
        circle.setAttribute("r", "4.5");
        const handle = document.createElementNS(ns, "line");
        handle.setAttribute("x1", "10");
        handle.setAttribute("y1", "10");
        handle.setAttribute("x2", "14");
        handle.setAttribute("y2", "14");
        [circle, handle].forEach((e) => {
            e.setAttribute("fill", "none");
            e.setAttribute("stroke", "currentColor");
            e.setAttribute("stroke-width", "2");
            e.setAttribute("stroke-linecap", "round");
            svg.appendChild(e);
        });
        return svg;
    }

    // ------------------------------------------------------------ Suggestions

    private updateSuggestions(): void {
        const inp = this.settings.input;
        const fragment = currentFragment(this.input.value);
        if (!inp.showSuggestions.value || fragment.length === 0 || !this.suggestValues.length) {
            this.closeSuggestions();
            return;
        }
        const cs = this.settings.matching.caseSensitive.value;
        const exclude = new Set(this.tokens.map((t) => (cs ? t.text : t.text.toLowerCase())));
        this.suggestions = getSuggestions(this.suggestValues, fragment, {
            caseSensitive: cs,
            max: inp.maxSuggestions.value,
            exclude
        });
        this.activeSuggestion = -1; // nothing pre-selected: Enter keeps what was typed
        this.renderSuggestions();
    }

    private closeSuggestions(): void {
        if (!this.suggestions.length && this.suggestBox.style.display === "none") return;
        this.suggestions = [];
        this.activeSuggestion = -1;
        this.renderSuggestions();
    }

    /** Adds the chosen value as an exact (quoted) chip and removes the half-typed text. */
    private pickSuggestion(sg: Suggestion): void {
        const text = this.input.value;
        const fragment = currentFragment(text);
        let cut = text.length;
        if (fragment.length) {
            const at = text.toLowerCase().lastIndexOf(fragment.toLowerCase());
            if (at >= 0) cut = at;
        }
        // drop a leading quote the user may have typed before the fragment
        this.input.value = text.substring(0, cut).replace(/["'\u201C\u2018]$/, "");
        const exists = this.tokens.some((t) => t.text === sg.text && t.quoted);
        if (!exists) this.tokens.push({ text: sg.text, quoted: true, isWildcard: false });
        this.suggestions = [];
        this.activeSuggestion = -1;
        this.renderSuggestions();
        this.commit(!this.isManual());
        this.input.focus();
    }

    private renderSuggestions(): void {
        const box = this.suggestBox;
        const list = this.suggestions;
        if (!list.length) {
            box.style.display = "none";
            box.replaceChildren();
            this.root.classList.remove("suggesting");
            this.input.setAttribute("aria-expanded", "false");
            this.input.removeAttribute("aria-activedescendant");
            return;
        }
        const showField = this.columns.length > 1;
        const frag = document.createDocumentFragment();
        list.forEach((sg, i) => {
            const opt = this.el("div", "mvps-suggest-item" + (i === this.activeSuggestion ? " active" : ""));
            opt.id = `${box.id}-opt-${i}`;
            opt.setAttribute("role", "option");
            opt.setAttribute("aria-selected", String(i === this.activeSuggestion));
            const label = this.el("span", "mvps-suggest-text", opt);
            if (sg.start >= 0) {
                this.el("span", "", label).textContent = sg.text.substring(0, sg.start);
                this.el("span", "mvps-suggest-hit", label).textContent = sg.text.substring(sg.start, sg.end);
                this.el("span", "", label).textContent = sg.text.substring(sg.end);
            } else {
                label.textContent = sg.text;
                const near = this.el("span", "mvps-suggest-near", opt);
                near.textContent = "close match";
            }
            if (showField) {
                const f = this.el("span", "mvps-suggest-field", opt);
                f.textContent = sg.field;
            }
            opt.addEventListener("click", () => this.pickSuggestion(sg));
            opt.addEventListener("mousemove", () => {
                if (this.activeSuggestion !== i) {
                    this.activeSuggestion = i;
                    this.renderSuggestions();
                }
            });
            frag.appendChild(opt);
        });
        box.replaceChildren(frag);
        // The list opens in the slicer's own layout (Power BI clips anything drawn outside a visual):
        // it takes the space under the input, sized for all suggestions (top 8 by default),
        // pushing the chips down; on a short slicer it uses what is left and scrolls.
        box.style.display = "";
        box.style.maxHeight = "";
        this.root.classList.add("suggesting");
        const rootRect = this.root.getBoundingClientRect();
        const boxRect = box.getBoundingClientRect();
        if (rootRect.height > 0) {
            const room = Math.floor(rootRect.bottom - boxRect.top - 6);
            box.style.maxHeight = Math.max(28, room) + "px";
        }
        this.input.setAttribute("aria-expanded", "true");
        const active = this.activeSuggestion >= 0 ? box.children[this.activeSuggestion] as HTMLElement : null;
        if (active) {
            this.input.setAttribute("aria-activedescendant", active.id);
            if (typeof active.scrollIntoView === "function") active.scrollIntoView({ block: "nearest" });
        }
    }

    // ------------------------------------------------------------ Actions

    private parseOptions(): Partial<ParseOptions> {
        const i = this.settings.input;
        return {
            splitOnComma: i.splitOnComma.value,
            splitOnSemicolon: i.splitOnSemicolon.value,
            splitOnPipe: i.splitOnPipe.value,
            splitOnSpace: i.splitOnSpace.value,
            caseSensitive: this.settings.matching.caseSensitive.value
        };
    }

    private matchOptions(): MatchOptions {
        const m = this.settings.matching;
        return {
            mode: (m.mode.value && (m.mode.value.value as MatchMode)) || "contains",
            caseSensitive: m.caseSensitive.value,
            quotedIsExact: m.quotedIsExact.value
        };
    }

    private consumeInput(apply: boolean): void {
        const text = this.input.value;
        if (text.trim().length) {
            const existing = this.tokens.map((t) => this.tokenKey(t));
            const seen = new Set(existing);
            for (const t of parseInput(text, this.parseOptions())) {
                const k = this.tokenKey(t);
                if (!seen.has(k)) { seen.add(k); this.tokens.push(t); }
            }
            this.input.value = "";
        }
        this.commit(apply || this.dirty && apply);
    }

    private tokenKey(t: Token): string {
        const cs = this.settings.matching.caseSensitive.value;
        return (t.quoted ? "q:" : "u:") + (cs ? t.text : t.text.toLowerCase());
    }

    private setExclude(v: boolean): void {
        if (this.exclude === v) return;
        this.exclude = v;
        this.commit(!this.isManual());
    }

    /**
     * Manual search: paste, typing, removing chips, Include/Exclude and "Remove not found"
     * only stage changes; the report is filtered when Search is clicked (or Enter is pressed).
     * Clear still resets the filter immediately.
     */
    private isManual(): boolean {
        return this.settings.search.requireSearch.value || this.legacyManual;
    }

    /** Recompute matches, render, and optionally push the filter to Power BI. */
    private commit(apply: boolean): void {
        this.recomputeMatches();
        if (apply) {
            this.applyFilter();
        } else {
            this.dirty = true;
        }
        this.render();
    }

    private recomputeMatches(): void {
        this.match = this.tokens.length && this.rows.length
            ? matchRows(this.rows, this.tokens, this.matchOptions())
            : { matchedRows: [], tokenHits: this.tokens.map(() => 0) };
    }

    // ------------------------------------------------------------ Filter

    private canUseDirectValues(): boolean {
        // Exact, non-wildcard values on one field do not depend on loaded data,
        // so they work for any column size.
        if (this.columns.length !== 1) return false;
        const o = this.matchOptions();
        return this.tokens.every((t) => !t.isWildcard && (o.mode === "exact" || (t.quoted && o.quotedIsExact)));
    }

    private isEmptyUntilSelected(): boolean {
        const e = this.settings.emptyState;
        if (e.showReaderToggle.value && this.readerEmpty !== null) return this.readerEmpty;
        return e.emptyUntilSelected.value;
    }

    /** Filter on an impossible value so the rest of the report shows no data. */
    private buildSentinelFilter(): IBasicFilter | null {
        const col = this.columns.find((c) => !(c.type && c.type.bool));
        if (!col) return null;
        const t = col.type;
        let v: string | number = EMPTY_SENTINEL_TEXT;
        if (t && (t.numeric || t.integer)) v = EMPTY_SENTINEL_NUMBER;
        else if (t && t.dateTime) v = EMPTY_SENTINEL_DATE;
        return buildBasicFilter(col, [v], false);
    }

    private applyEmptyState(): void {
        const sentinel = this.isEmptyUntilSelected() ? this.buildSentinelFilter() : null;
        if (sentinel) {
            this.host.applyJsonFilter(sentinel, "general", "filter", FilterAction.merge);
            this.lastSignature = filterSignature(sentinel);
        } else {
            this.host.applyJsonFilter(null, "general", "filter", FilterAction.remove);
            this.lastSignature = "";
        }
        this.persist();
    }

    /** Keeps the empty-state filter in step with the setting while no values are entered. */
    private reconcileEmptyState(current: IFilter | undefined): void {
        if (!this.columns.length || this.tokens.length || this.dirty || this.pendingApply) return;
        const want = this.isEmptyUntilSelected();
        const has = isSentinelFilter(current);
        if (want !== has) this.applyEmptyState();
    }

    private applyFilter(): void {
        this.dirty = false;
        if (!this.columns.length) return;

        if (!this.tokens.length) {
            this.applyEmptyState();
            return;
        }

        const direct = this.canUseDirectValues();
        if (!direct && this.moreDataAvailable && this.fetchRounds < MAX_FETCH_ROUNDS) {
            // need every distinct value before matching; resume after data arrives
            this.pendingApply = true;
            this.requestMoreData();
            return;
        }
        this.pendingApply = false;

        let filter: IBasicFilter | ITupleFilter;
        const col0 = this.columns[0];

        if (direct) {
            const vals = this.tokens
                .map((t) => coerceToColumnType(t.text.replace(/\\([*?])/g, "$1"), col0))
                .filter((v) => v !== null) as (string | number | boolean)[];
            filter = buildBasicFilter(col0, vals, this.exclude);
        } else if (this.columns.length === 1) {
            const matched = this.match.matchedRows.map((r) => this.rows[r][0]);
            if (!matched.length) {
                if (this.exclude) {
                    this.host.applyJsonFilter(null, "general", "filter", FilterAction.remove);
                    this.lastSignature = "";
                    this.persist();
                    return;
                }
                // nothing matched: filter to the literal text so the report shows no rows
                matched.push(...this.tokens.map((t) => t.text));
            }
            filter = buildBasicFilter(col0, matched, this.exclude);
        } else {
            const matchedSet = new Set(this.match.matchedRows);
            let selected: CellValue[][];
            if (this.exclude) {
                selected = this.rows.filter((_r, i) => !matchedSet.has(i));
            } else {
                selected = this.match.matchedRows.map((i) => this.rows[i]);
            }
            if (!selected.length) {
                // include + no match, or exclude + everything matched -> show nothing
                filter = buildBasicFilter(col0, this.tokens.map((t) => t.text), false);
            } else {
                filter = buildTupleFilter(this.columns, selected);
            }
        }

        this.host.applyJsonFilter(filter, "general", "filter", FilterAction.merge);
        this.lastSignature = filterSignature(filter);
        this.persist();
    }

    private requestMoreData(): void {
        if (this.loadingMore) return;
        this.fetchRounds++;
        this.loadingMore = this.host.fetchMoreData(true);
        if (!this.loadingMore) {
            // host refused (memory limit) - work with what we have
            this.moreDataAvailable = false;
            if (this.pendingApply) this.applyFilter();
        }
        this.render();
    }

    private persist(): void {
        this.host.persistProperties({
            merge: [{
                objectName: "state",
                selector: null,
                properties: {
                    tokens: JSON.stringify(this.tokens),
                    exclude: this.exclude,
                    signature: this.lastSignature
                }
            }]
        });
    }

    /** Restores chips from a filter that this visual did not just apply (bookmark, reset, report open). */
    private syncFromExternalFilter(filters: powerbi.IFilter[] | undefined): void {
        const f = (filters && filters.length ? filters[0] : undefined) as unknown as IFilter | undefined;
        const sig = filterSignature(f);
        if (sig === this.lastSignature) return;

        this.lastSignature = sig;
        if (!f || isSentinelFilter(f)) {
            this.tokens = [];
            this.exclude = false;
            return;
        }
        const anyF = f as unknown as { operator?: string; values?: unknown[] };
        this.exclude = anyF.operator === "NotIn";
        const texts = new Set<string>();
        for (const v of anyF.values || []) {
            if (Array.isArray(v)) {
                // tuple: take the first element's value
                const first = v[0] as { value?: unknown } | undefined;
                if (first && first.value !== undefined && first.value !== null) texts.add(String(first.value));
            } else if (v !== null && v !== undefined) {
                texts.add(String(v));
            }
        }
        this.tokens = Array.from(texts).map((t) => ({ text: t, quoted: true, isWildcard: false }));
    }

    // ------------------------------------------------------------ Update

    public update(options: VisualUpdateOptions): void {
        this.host.eventService.renderingStarted(options);
        try {
            const dv = options.dataViews && options.dataViews[0];
            this.settings = this.formattingSettingsService.populateFormattingSettingsModel(VisualFormattingSettingsModel, dv);
            this.inheritAccent(dv);
            const objs = dv && dv.metadata && dv.metadata.objects;
            const searchObj = objs && objs["search"];
            this.legacyManual = !!(objs && objs["input"] && objs["input"]["autoApply"] === false &&
                !(searchObj && searchObj["requireSearch"] !== undefined));

            if (!this.initialized) {
                const state = readState(dv);
                try {
                    const parsed = JSON.parse(state.tokens) as Token[];
                    this.tokens = Array.isArray(parsed) ? parsed.filter((t) => t && typeof t.text === "string") : [];
                } catch {
                    this.tokens = [];
                }
                this.exclude = state.exclude;
                this.lastSignature = state.signature;
                this.initialized = true;
            }

            this.viewport = options.viewport || this.viewport;
            this.isInFocus = !!options.isInFocus;
            this.readData(dv, options.operationKind);
            this.syncFromExternalFilter(options.jsonFilters);
            this.recomputeMatches();
            this.reconcileEmptyState((options.jsonFilters && options.jsonFilters[0]) as unknown as IFilter | undefined);

            if (this.moreDataAvailable && !this.loadingMore && (this.pendingApply || this.needsFullData())) {
                this.requestMoreData();
            } else if (this.pendingApply && !this.loadingMore) {
                this.applyFilter();
            }

            this.render();
            this.host.eventService.renderingFinished(options);
        } catch (e) {
            this.host.eventService.renderingFailed(options, String(e));
        }
    }

    private needsFullData(): boolean {
        return this.tokens.length > 0 && !this.canUseDirectValues();
    }

    private readData(dv: powerbi.DataView | undefined, op: powerbi.VisualDataChangeOperationKind | undefined): void {
        const table = dv && dv.table;
        if (!table || !table.columns || !table.columns.length) {
            this.columns = [];
            this.rows = [];
            this.suggestValues = [];
            this.moreDataAvailable = false;
            this.loadingMore = false;
            return;
        }
        if (op === powerbi.VisualDataChangeOperationKind.Create) {
            this.fetchRounds = 0;
        }
        this.columns = table.columns;
        this.rows = (table.rows || []) as CellValue[][];
        this.suggestValues = [];
        this.columns.forEach((col, c) => {
            const seen = new Set<string>();
            for (const r of this.rows) {
                const t = cellToText(r[c]);
                if (t && !seen.has(t)) {
                    seen.add(t);
                    this.suggestValues.push({ text: t, field: col.displayName });
                }
            }
        });
        this.moreDataAvailable = !!(dv.metadata && dv.metadata.segment);
        this.loadingMore = false;
    }

    // ------------------------------------------------------------ Render

    private render(): void {
        const d = this.settings.display;
        const palette = this.host.colorPalette;
        const hc = palette.isHighContrast;
        const fg = hc ? palette.foreground.value : d.fontColor.value.value;
        const bg = hc ? palette.background.value : d.background.value.value;
        const accent = hc ? palette.foregroundSelected.value : d.accentColor.value.value;
        const chipBg = hc ? palette.background.value : (this.exclude ? d.excludeChipColor.value.value : d.chipColor.value.value);
        const nfColor = hc ? palette.hyperlink.value : d.notFoundColor.value.value;

        this.root.style.setProperty("--mvps-font-size", d.fontSize.value + "px");
        this.root.style.setProperty("--mvps-fg", fg);
        this.root.style.setProperty("--mvps-bg", bg);
        this.root.style.setProperty("--mvps-accent", accent);
        this.root.style.setProperty("--mvps-chip-bg", chipBg);
        this.root.style.setProperty("--mvps-nf", nfColor);
        const sc0 = this.settings.search;
        this.root.style.setProperty("--mvps-search-bg", hc ? palette.foregroundSelected.value : sc0.buttonColor.value.value);
        this.root.style.setProperty("--mvps-search-fg", hc ? palette.background.value : sc0.iconColor.value.value);
        this.root.style.setProperty("--mvps-mode-font-size", d.modeFontSize.value + "px");
        this.root.style.setProperty("--mvps-mode-color", hc ? palette.foregroundSelected.value : d.modeColor.value.value);

        // heading + description
        const h = this.settings.header;
        const showHeading = h.showHeading.value && h.headingText.value.trim().length > 0;
        const showDesc = h.showDescription.value && h.descriptionText.value.trim().length > 0;
        this.headerEl.style.display = showHeading || showDesc ? "" : "none";
        this.headingEl.style.display = showHeading ? "" : "none";
        this.headingEl.textContent = h.headingText.value;
        this.headingEl.style.fontSize = h.headingFontSize.value + "px";
        this.headingEl.style.fontWeight = h.headingBold.value ? "600" : "400";
        this.headingEl.style.color = hc ? fg : h.headingColor.value.value;
        this.descEl.style.display = showDesc ? "" : "none";
        this.descEl.textContent = h.descriptionText.value;
        this.descEl.style.fontSize = h.descriptionFontSize.value + "px";
        this.descEl.style.color = hc ? fg : h.descriptionColor.value.value;
        this.headerEl.style.textAlign = (h.headingAlign.value && String(h.headingAlign.value.value)) || "left";

        // layout: adaptive classes, resizable input, focus-mode button
        const adaptive = this.settings.layout.adaptiveLayout.value;
        this.root.classList.toggle("compact", adaptive && this.viewport.height > 0 && this.viewport.height < 150);
        this.root.classList.toggle("narrow", adaptive && this.viewport.width > 0 && this.viewport.width < 260);
        this.input.classList.toggle("resizable", this.settings.input.resizableInput.value);
        this.input.style.maxHeight = Math.max(40, Math.round(this.viewport.height * 0.6)) + "px";
        this.expandBtn.style.display = this.settings.layout.showExpandButton.value && !this.isInFocus ? "" : "none";

        // no field bound
        if (!this.columns.length) {
            this.toolbar.style.display = "none";
            this.chips.replaceChildren();
            this.input.disabled = true;
            this.input.placeholder = "Add one or more fields to 'Fields to search'";
            this.applyBtn.style.display = "none";
            this.footer.style.display = "none";
            return;
        }
        const interactive = this.host.hostCapabilities.allowInteractions !== false;
        this.input.disabled = !interactive;
        [this.includeBtn, this.excludeBtn, this.clearBtn, this.applyBtn, this.removeNotFoundBtn, this.emptyToggle].forEach((b) => { b.disabled = !interactive; });
        this.root.classList.toggle("read-only", !interactive);
        this.input.placeholder = this.settings.input.placeholder.value;
        this.toolbar.style.display = "";
        this.footer.style.display = "";

        // mode toggle
        const showToggle = d.showModeToggle.value;
        (this.includeBtn.parentElement as HTMLElement).style.display = showToggle ? "" : "none";
        this.includeBtn.classList.toggle("active", !this.exclude);
        this.excludeBtn.classList.toggle("active", this.exclude);
        this.includeBtn.setAttribute("aria-checked", String(!this.exclude));
        this.excludeBtn.setAttribute("aria-checked", String(this.exclude));

        // summary
        const nf = this.match.tokenHits.filter((h) => h === 0).length;
        const dataAware = !this.canUseDirectValues() || this.rows.length > 0;
        let summary = this.tokens.length ? `${this.tokens.length} value${this.tokens.length === 1 ? "" : "s"}` : "";
        if (this.tokens.length && dataAware) {
            summary += ` · ${this.match.matchedRows.length} match${this.match.matchedRows.length === 1 ? "" : "es"}`;
            if (nf && d.showNotFound.value) summary += ` · ${nf} not found`;
        }
        this.summary.textContent = summary;
        this.clearBtn.style.display = this.tokens.length ? "" : "none";

        const manual = this.isManual();
        const pending = manual && this.dirty;
        const label = this.settings.search.buttonText.value.trim() || DEFAULT_SEARCH_TEXT;
        this.applyLabel.textContent = label;
        this.applyLabel.style.display = this.settings.search.showButtonText.value ? "" : "none";
        this.applyBtn.classList.toggle("icon-only", !this.settings.search.showButtonText.value);
        this.applyBtn.title = pending ? `${label} (changes not applied yet)` : label;
        this.applyBtn.setAttribute("aria-label", this.applyBtn.title);
        this.applyBtn.style.display = manual || this.dirty ? "" : "none";
        this.applyBtn.classList.toggle("pending", pending);
        this.applyBtn.classList.toggle("idle", manual && !this.dirty);
        this.root.classList.toggle("pending", pending);

        // chips
        const frag = document.createDocumentFragment();
        this.tokens.forEach((t, i) => {
            const hits = this.match.tokenHits[i] || 0;
            const notFound = d.showNotFound.value && dataAware && hits === 0 && !this.loadingMore;
            const chip = this.el("span", "mvps-chip" + (notFound ? " not-found" : "") + (this.exclude ? " exclude" : ""));
            chip.setAttribute("role", "listitem");
            const label = this.el("span", "mvps-chip-text", chip);
            label.textContent = t.quoted ? `"${t.text}"` : t.text;
            label.title = t.isWildcard ? "Wildcard pattern" : (t.quoted ? "Quoted value" : "Search value");
            if (d.showCounts.value && dataAware) {
                const c = this.el("span", "mvps-chip-count", chip);
                c.textContent = String(hits);
            }
            const x = this.el("button", "mvps-chip-x", chip);
            x.textContent = "×";
            x.setAttribute("aria-label", `Remove ${t.text}`);
            x.disabled = this.host.hostCapabilities.allowInteractions === false;
            x.addEventListener("click", () => {
                this.tokens.splice(i, 1);
                this.commit(!this.isManual());
            });
            frag.appendChild(chip);
        });
        this.chips.replaceChildren(frag);

        // footer: reader switch for the empty state + messages
        const es = this.settings.emptyState;
        const emptyOn = this.isEmptyUntilSelected();
        this.emptyToggle.style.display = es.showReaderToggle.value ? "" : "none";
        this.emptyToggle.setAttribute("aria-checked", String(emptyOn));
        this.emptyToggle.classList.toggle("on", emptyOn);
        this.emptyToggle.textContent = "Hide data until values are entered";

        let msg = "";
        const emptyActive = emptyOn && !this.tokens.length && !!this.buildSentinelFilter();
        this.root.classList.toggle("empty-active", emptyActive);
        if (emptyActive && es.showMessage.value && es.messageText.value.trim()) {
            const box = this.el("div", "mvps-empty", this.chips);
            box.textContent = es.messageText.value;
        }
        const sc = this.settings.search;
        if (pending && sc.showPendingHint.value && sc.pendingText.value.trim()) {
            msg = sc.pendingText.value;
        } else if (this.loadingMore) {
            msg = `Loading values… (${this.rows.length.toLocaleString()} so far)`;
        } else if (this.moreDataAvailable && this.needsFullData()) {
            msg = `Matched against the first ${this.rows.length.toLocaleString()} values only (data limit).`;
        }
        this.message.textContent = msg;
        this.removeNotFoundBtn.style.display = nf && d.showNotFound.value && dataAware && !this.loadingMore ? "" : "none";
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return this.formattingSettingsService.buildFormattingModel(this.settings);
    }
}
