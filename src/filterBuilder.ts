/*
 *  Multi Select List Slicer for Power BI
 *  Copyright (c) 2026 Janmejoy Kar. All rights reserved. See LICENSE.
 */
/*
 *  Builds the JSON filter that Power BI applies to other visuals.
 *
 *  - One field   -> Basic filter, operator In / NotIn, on the matched distinct values.
 *  - Many fields -> Tuple filter (operator In) on the matched combinations.
 *                   Tuple filters only support "In", so Exclude mode sends the
 *                   complement (every loaded combination that did NOT match).
 */
"use strict";

import powerbi from "powerbi-visuals-api";
import { BasicFilter, TupleFilter, IFilterColumnTarget, IFilterHierarchyTarget, IFilterTarget, ITupleFilter, IBasicFilter, ITupleElementValue } from "powerbi-models";
import { CellValue } from "./matcher";

type Primitive = string | number | boolean;

interface ExprLike {
    kind?: number;
    ref?: string;
    level?: string;
    source?: { entity?: string };
    arg?: ExprLike;
    hierarchy?: string;
}

/** Resolves the filter target for a bound column (plain column or hierarchy level). */
export function getTarget(column: powerbi.DataViewMetadataColumn): IFilterTarget {
    const expr = (column as unknown as { expr?: ExprLike }).expr;
    // Hierarchy level, e.g. Date hierarchy -> Year
    if (expr && expr.level && expr.arg) {
        const hierarchyExpr = expr.arg;
        const entityExpr = hierarchyExpr.arg;
        if (hierarchyExpr.hierarchy && entityExpr && entityExpr.source && entityExpr.source.entity) {
            const t: IFilterHierarchyTarget = {
                table: entityExpr.source.entity,
                hierarchy: hierarchyExpr.hierarchy,
                hierarchyLevel: expr.level
            };
            return t;
        }
    }
    // Plain column
    if (expr && expr.ref && expr.source && expr.source.entity) {
        const t: IFilterColumnTarget = { table: expr.source.entity, column: expr.ref };
        return t;
    }
    // Fallback: queryName is "Table.Column"
    const q = column.queryName || "";
    const dot = q.indexOf(".");
    const t: IFilterColumnTarget = { table: q.substring(0, dot), column: q.substring(dot + 1) };
    return t;
}

export function toFilterValue(v: CellValue): Primitive | null {
    if (v === null || v === undefined) return null;
    if (v instanceof Date) return v.toISOString();
    return v;
}

export function buildBasicFilter(column: powerbi.DataViewMetadataColumn, values: CellValue[], exclude: boolean): IBasicFilter {
    const seen = new Set<string>();
    const vals: Primitive[] = [];
    for (const v of values) {
        const fv = toFilterValue(v);
        if (fv === null) continue;
        const k = typeof fv + ":" + String(fv);
        if (seen.has(k)) continue;
        seen.add(k);
        vals.push(fv);
    }
    return new BasicFilter(getTarget(column), exclude ? "NotIn" : "In", vals).toJSON();
}

export function buildTupleFilter(columns: powerbi.DataViewMetadataColumn[], rows: CellValue[][]): ITupleFilter {
    const target = columns.map(getTarget);
    const values: ITupleElementValue[][] = rows.map((row) =>
        row.map((v) => ({ value: (toFilterValue(v) ?? "") as Primitive }))
    );
    return new TupleFilter(target, "In", values).toJSON();
}

/** Convert pasted text to the column's type for direct (data-independent) exact filters. */
export function coerceToColumnType(text: string, column: powerbi.DataViewMetadataColumn): Primitive | null {
    const type = column.type;
    if (type && (type.numeric || type.integer)) {
        const n = Number(text.replace(/,/g, ""));
        return isNaN(n) ? null : n;
    }
    if (type && type.bool) {
        const l = text.toLowerCase();
        if (l === "true" || l === "1" || l === "yes") return true;
        if (l === "false" || l === "0" || l === "no") return false;
        return null;
    }
    return text;
}
