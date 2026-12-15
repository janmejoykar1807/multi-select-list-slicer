# Multi Select List Slicer for Power BI

Paste a list of values from Excel, CSV, a SQL `IN (...)` list or anything else, and filter the report on **one or more fields**. Values can match by **contains, exact, starts with, ends with, or wildcard (`*` `?`)**, in **Include or Exclude** mode. Each value shows as a chip with its match count, and values that are not in the data are highlighted.

![Multi Select List Slicer filtering an orders report](docs/screenshot.png)

## Install

1. Download the latest `MultiSelectListSlicer.<version>.pbiviz` from [Releases](https://github.com/janmejoykar1807/multi-select-list-slicer/releases).
2. In Power BI Desktop: **Visualizations pane → … (Get more visuals) → Import a visual from a file**, then pick the file.
3. Add one or more fields to **Fields to search**, then paste values into the slicer.

---

## 1. Features

| # | Feature | Details |
|---|---------|---------|
| 1 | Paste anything | Splits on new lines, tabs (Excel blocks), commas, semicolons and pipes. Each delimiter can be turned on or off; splitting on spaces is optional. |
| 2 | Quoted values | `'Acme, Inc.'` or `"Bolt; Co"` stay as one value. A doubled quote (`O''Brien`) stands for a literal quote. A pasted `( ... )` SQL list is unwrapped. |
| 3 | Match types | Contains (default), Exact, Starts with, Ends with. Quoted values match exactly by default (toggle). |
| 4 | Wildcards | `*` matches any run of characters and `?` matches one character, against the whole value. Type `\*` or `\?` to search for the literal character. |
| 5 | Multiple fields | Bind up to 5 fields. A value selects a row when it matches **any** bound field. |
| 6 | Include / Exclude | A toggle in the visual switches between In and Not In. Exclude mode strikes through the chips. |
| 7 | Chips + not-found | Each chip shows its match count and has a × button. Values with no match get a dashed red outline, and **Remove not found** clears them in one click. |
| 8 | Bookmarks, reset, sync | The visual rebuilds its chips from the active filter when you open a bookmark, use Reset to default, or sync slicers. Its state is saved with the report. |
| 9 | Keyboard | Enter applies (runs the search), Shift+Enter adds a new line, and Backspace on an empty box removes the last chip. All controls are buttons you can reach with Tab. |
| 10 | Heading + description | Optional heading (text, size, color, bold, alignment) and description text above the input. Defaults are off; the description default text explains how to paste. |
| 11 | Resizing | Readers can drag the corner of the input box to resize it. The ⤢ button opens the slicer in focus mode. The layout adapts when the author makes the visual small (one scrolling row of chips) or narrow. The outer frame is resized by the report author in Edit mode, as for every Power BI visual. |
| 12 | Empty state | "Show no data until values are entered" filters the report to nothing until values are pasted. It can show a message, and the author can let readers switch it on or off in the visual. |
| 13 | Search button (on by default) | Turn on "Filter only when Search is clicked" and pasting, typing, removing chips, Include/Exclude and "Remove not found" only stage changes. The report filters when the reader clicks the **magnifying-glass** Search button or presses Enter. Clear still resets at once. Button text and hint text can be changed. |
| 14 | Type-ahead suggestions | While typing, the slicer opens a list right under the box (inside the slicer, pushing the chips down, so Power BI never cuts it off) with the closest values from the bound fields: exact, starts with, word starts with, contains, then close spellings (typos). Pick with a click or the arrow keys + Enter; the value is added as an exact chip. Enter without picking keeps what was typed. |
| 15 | Certification-ready | No external requests, no `innerHTML`, no `eval`, Rendering Events API, high-contrast mode, context menu, `npm audit` clean. |

## 2. How the filter is built

| Situation | Filter sent to Power BI | Data dependency |
|-----------|------------------------|-----------------|
| 1 field, Exact (or quoted) values, no wildcards | Basic `In` / `NotIn` on the pasted values themselves | None, so it works on columns of any size |
| 1 field, Contains / Starts / Ends / Wildcard | Basic `In` / `NotIn` on the distinct values that matched | Matches against the values loaded into the visual |
| 2–5 fields, Include | Tuple `In` on the matched combinations | Same as above |
| 2–5 fields, Exclude | Tuple `In` on the **non-matched** combinations (tuple filters only support `In`) | Same as above |

**Why not Power BI's Advanced filter for Contains?** An Advanced filter allows only 2 conditions per field, so it can't handle a pasted list of 50 values. This visual matches inside the visual instead and sends exact values. The trade-off is the data limit below.

### Data limit
The visual loads distinct values in 30,000-row windows and calls `fetchMoreData` until all are loaded, which can take up to 50 rounds or until Power BI's memory limit. If not every value could be loaded, the footer says matching used only the first *N* values. Exact mode on a single field has no such limit.

## 3. Formatting pane

| Card | Setting | Default |
|------|---------|---------|
| Heading and description | Show heading / text / size / color / bold / alignment | Off / "Multi Select List Slicer" / 14 / #252423 / On / Left |
| | Show description / text / size / color | Off / "Paste values from Excel, CSV or a SQL list. Wrap a value in quotes for an exact match." / 11 / #605E5C |
| Matching | Match type | Contains |
| | Case sensitive | Off |
| | Quoted values match exactly | On |
| Input | Split on comma / semicolon / pipe / space | On / On / On / Off |
| | Let readers resize the input box | On |
| | Suggest matching values while typing / number of suggestions | On / 8 (3–20) |
| | Input box hint text | "Paste or type values…" |
| Search button | Filter only when Search is clicked | On (turn off to filter as soon as values are pasted) |
| | Button label (tooltip) / Show label next to icon | "Search" / Off (icon only) |
| | Button color / icon and label color | Follows Accent color until set / #FFFFFF |
| | Show hint while not applied / hint text | On / "Click Search to filter the report" |
| Empty state | Show no data until values are entered | Off |
| | Let readers switch this on or off | Off |
| | Show message while empty / message text | On / "Enter values to see data" |
| Layout | Show expand (focus mode) button | On |
| | Adapt layout to small sizes | On |
| Display | Show Include/Exclude toggle, Highlight not found, Show match counts | On |
| | Include/Exclude text size / selected color | 11 / follows Accent color until set |
| | Text size, text color, input background, chip colors (include/exclude), not-found color, accent color | Power BI default palette |

## 4. Develop

```bash
npm install -g powerbi-visuals-tools   # latest
npm install
npm test               # 56 unit + DOM tests (parser, matcher, filters, visual flow)
npm run eslint         # certification lint rules
npm audit              # must be 0 high/moderate
pbiviz start           # dev server -> Power BI Service "Developer visual"
pbiviz package --certification-audit   # builds dist/*.pbiviz
```

To test in Power BI Desktop, use **Import a visual from a file** and select `dist/*.pbiviz`.

### Source layout
| File | Purpose |
|------|---------|
| `src/parser.ts` | Clipboard text → tokens (delimiters, quotes, wildcards, de-duplication) |
| `src/matcher.ts` | Token → predicate; matches rows; per-token hit counts |
| `src/suggest.ts` | Type-ahead ranking: exact, prefix, word start, contains, close spelling |
| `src/filterBuilder.ts` | Basic / Tuple JSON filters, filter target resolution, type conversion |
| `src/settings.ts` | Formatting pane model + persisted state reader |
| `src/visual.ts` | DOM, events, fetchMoreData, bookmark sync, rendering events |
| `test/` | Jest tests |

## 5. Publish to AppSource + request certification

### 5.1 Before you submit
| # | Item | Status |
|---|------|--------|
| 1 | Replace `author.email` in `pbiviz.json` with your real support email | **To do** |
| 2 | Public GitHub repo `multi-select-list-slicer` | Done |
| 3 | Branch named exactly `certification` matching the submitted package | Done (update it on each resubmission) |
| 4 | `.gitignore` excludes `node_modules`, `.tmp`, `dist` | Done |
| 5 | `package.json` has `typescript`, `eslint`, `eslint-plugin-powerbi-visuals` and the `eslint` script | Done |
| 6 | `npm install`, `pbiviz package`, `npm audit`, `npm run eslint` run clean | Done (re-run before you submit) |
| 7 | Latest `powerbi-visuals-api` and `powerbi-visuals-tools` | Done (API 5.11.1, tools 7.2.2). Check again at submission time |
| 8 | Test with Microsoft's sample report dataset; make sure the browser console shows no errors | **To do** |

### 5.2 Assets for Partner Center
| Asset | Spec |
|-------|------|
| Package | `dist/*.pbiviz` |
| Sample report | `.pbix` that uses the visual, with a short "how to use" page |
| Logo | 300×300 PNG → `assets/store/logo-300.png` (included) |
| Screenshots | 1–5 images, 1366×768 PNG |
| Short and long descriptions, search keywords | Multi select list slicer, paste filter, list filter, contains filter, wildcard |
| Privacy policy URL | Can say the visual collects no data and makes no external calls |
| Support URL | GitHub Issues link |
| License | Your own EULA, based on `LICENSE` (all rights reserved; free use of the official visual) |

### 5.3 Steps
1. Partner Center → Marketplace offers → **New offer → Power BI visual**.
2. Fill in the listing, upload the package and the sample `.pbix`, then submit. Microsoft validates the offer first.
3. After AppSource approves the offer: **Product setup → Request Power BI certification**. In *Notes for certification*, add the repository link (give `pbicvsupport` read access if the repo is private).
4. Timelines: the listing appears in AppSource within hours of approval, and in Desktop/Service about 10–14 days later. The certification badge takes about 3 weeks.

## 6. Known limitations
- The empty state works by filtering on a value that can't exist in the data. Cards show "(Blank)" and tables show no rows. It needs at least one non-Boolean field in "Fields to search".
- A reader's choice in the "Hide data until values are entered" switch lasts for their session; it is not saved to the report.
- Date fields match against `yyyy-mm-dd` text. For other date formats, bind a text version of the column.
- When opening a bookmark changes the filter, the chips are rebuilt from the filter's exact values, not the original contains or wildcard terms. Saving the report keeps the original terms.
- Suggestions come from the values loaded into the visual (up to the data limit above).
- Every pasted value is matched against all bound fields; you can't send a value to one specific field.

## 7. License

Copyright (c) 2026 Janmejoy Kar. All rights reserved.

- **Using the visual:** the official `.pbiviz` from this repo's [Releases](https://github.com/janmejoykar1807/multi-select-list-slicer/releases) (or the AppSource listing, when published) may be used in Power BI reports free of charge, for personal or commercial work.
- **Source code:** published for reading and review only. Copying, modifying, redistributing, rebranding or reselling it needs written permission.

See [LICENSE](LICENSE) for the full terms. To ask for other permissions, [open an issue](https://github.com/janmejoykar1807/multi-select-list-slicer/issues).
