/*
 *  Multi Select List Slicer for Power BI
 *  Copyright (c) 2026 Janmejoy Kar. All rights reserved. See LICENSE.
 */
/*
 *  Formatting pane model for the Multi Select List Slicer.
 */
"use strict";

import powerbi from "powerbi-visuals-api";
import { formattingSettings } from "powerbi-visuals-utils-formattingmodel";

import Card = formattingSettings.SimpleCard;
import Slice = formattingSettings.Slice;
import Model = formattingSettings.Model;

export const MATCH_MODES: powerbi.IEnumMember[] = [
    { value: "contains", displayName: "Contains" },
    { value: "exact", displayName: "Exact match" },
    { value: "startsWith", displayName: "Starts with" },
    { value: "endsWith", displayName: "Ends with" }
];

export const ALIGNMENTS: powerbi.IEnumMember[] = [
    { value: "left", displayName: "Left" },
    { value: "center", displayName: "Center" },
    { value: "right", displayName: "Right" }
];

export const DEFAULT_DESCRIPTION = "Paste values from Excel, CSV or a SQL list. Wrap a value in quotes for an exact match.";

class HeaderCard extends Card {
    showHeading = new formattingSettings.ToggleSwitch({ name: "showHeading", displayName: "Show heading", value: false });
    headingText = new formattingSettings.TextInput({ name: "headingText", displayName: "Heading text", value: "Multi Select List Slicer", placeholder: "Heading" });
    headingFontSize = new formattingSettings.NumUpDown({ name: "headingFontSize", displayName: "Heading size", value: 14, options: { minValue: { type: powerbi.visuals.ValidatorType.Min, value: 8 }, maxValue: { type: powerbi.visuals.ValidatorType.Max, value: 40 } } });
    headingColor = new formattingSettings.ColorPicker({ name: "headingColor", displayName: "Heading color", value: { value: "#252423" } });
    headingBold = new formattingSettings.ToggleSwitch({ name: "headingBold", displayName: "Bold heading", value: true });
    headingAlign = new formattingSettings.ItemDropdown({ name: "headingAlign", displayName: "Alignment", items: ALIGNMENTS, value: ALIGNMENTS[0] });
    showDescription = new formattingSettings.ToggleSwitch({ name: "showDescription", displayName: "Show description", value: false });
    descriptionText = new formattingSettings.TextArea({ name: "descriptionText", displayName: "Description text", value: DEFAULT_DESCRIPTION, placeholder: DEFAULT_DESCRIPTION });
    descriptionFontSize = new formattingSettings.NumUpDown({ name: "descriptionFontSize", displayName: "Description size", value: 11, options: { minValue: { type: powerbi.visuals.ValidatorType.Min, value: 8 }, maxValue: { type: powerbi.visuals.ValidatorType.Max, value: 24 } } });
    descriptionColor = new formattingSettings.ColorPicker({ name: "descriptionColor", displayName: "Description color", value: { value: "#605E5C" } });
    name = "header";
    displayName = "Heading and description";
    slices: Slice[] = [this.showHeading, this.headingText, this.headingFontSize, this.headingColor, this.headingBold, this.headingAlign,
        this.showDescription, this.descriptionText, this.descriptionFontSize, this.descriptionColor];
}

class MatchingCard extends Card {
    mode = new formattingSettings.ItemDropdown({
        name: "mode",
        displayName: "Match type",
        items: MATCH_MODES,
        value: MATCH_MODES[0]
    });
    caseSensitive = new formattingSettings.ToggleSwitch({
        name: "caseSensitive",
        displayName: "Case sensitive",
        value: false
    });
    quotedIsExact = new formattingSettings.ToggleSwitch({
        name: "quotedIsExact",
        displayName: "Quoted values match exactly",
        value: true
    });
    name = "matching";
    displayName = "Matching";
    slices: Slice[] = [this.mode, this.caseSensitive, this.quotedIsExact];
}

class InputCard extends Card {
    splitOnComma = new formattingSettings.ToggleSwitch({ name: "splitOnComma", displayName: "Split on comma", value: true });
    splitOnSemicolon = new formattingSettings.ToggleSwitch({ name: "splitOnSemicolon", displayName: "Split on semicolon", value: true });
    splitOnPipe = new formattingSettings.ToggleSwitch({ name: "splitOnPipe", displayName: "Split on pipe ( | )", value: true });
    splitOnSpace = new formattingSettings.ToggleSwitch({ name: "splitOnSpace", displayName: "Split on space", value: false });
    resizableInput = new formattingSettings.ToggleSwitch({ name: "resizableInput", displayName: "Let readers resize the input box", value: true });
    showSuggestions = new formattingSettings.ToggleSwitch({ name: "showSuggestions", displayName: "Suggest matching values while typing", value: true });
    maxSuggestions = new formattingSettings.NumUpDown({ name: "maxSuggestions", displayName: "Number of suggestions", value: 8, options: { minValue: { type: powerbi.visuals.ValidatorType.Min, value: 3 }, maxValue: { type: powerbi.visuals.ValidatorType.Max, value: 20 } } });
    placeholder = new formattingSettings.TextInput({
        name: "placeholder",
        displayName: "Input box hint text",
        value: "Paste or type values…",
        placeholder: ""
    });
    name = "input";
    displayName = "Input";
    slices: Slice[] = [this.splitOnComma, this.splitOnSemicolon, this.splitOnPipe, this.splitOnSpace, this.resizableInput, this.showSuggestions, this.maxSuggestions, this.placeholder];
}

class DisplayCard extends Card {
    showModeToggle = new formattingSettings.ToggleSwitch({ name: "showModeToggle", displayName: "Show Include/Exclude toggle", value: true });
    modeFontSize = new formattingSettings.NumUpDown({ name: "modeFontSize", displayName: "Include/Exclude text size", value: 11, options: { minValue: { type: powerbi.visuals.ValidatorType.Min, value: 8 }, maxValue: { type: powerbi.visuals.ValidatorType.Max, value: 24 } } });
    modeColor = new formattingSettings.ColorPicker({ name: "modeColor", displayName: "Include/Exclude selected color (follows Accent color until set)", value: { value: "#118DFF" } });
    showNotFound = new formattingSettings.ToggleSwitch({ name: "showNotFound", displayName: "Highlight values not found", value: true });
    showCounts = new formattingSettings.ToggleSwitch({ name: "showCounts", displayName: "Show match counts", value: true });
    fontSize = new formattingSettings.NumUpDown({ name: "fontSize", displayName: "Text size", value: 11, options: { minValue: { type: powerbi.visuals.ValidatorType.Min, value: 8 }, maxValue: { type: powerbi.visuals.ValidatorType.Max, value: 24 } } });
    fontColor = new formattingSettings.ColorPicker({ name: "fontColor", displayName: "Text color", value: { value: "#252423" } });
    background = new formattingSettings.ColorPicker({ name: "background", displayName: "Input background", value: { value: "#FFFFFF" } });
    chipColor = new formattingSettings.ColorPicker({ name: "chipColor", displayName: "Chip color (include)", value: { value: "#E6F0FA" } });
    excludeChipColor = new formattingSettings.ColorPicker({ name: "excludeChipColor", displayName: "Chip color (exclude)", value: { value: "#FBE9E7" } });
    notFoundColor = new formattingSettings.ColorPicker({ name: "notFoundColor", displayName: "Not-found color", value: { value: "#A4262C" } });
    accentColor = new formattingSettings.ColorPicker({ name: "accentColor", displayName: "Accent color", value: { value: "#118DFF" } });
    name = "display";
    displayName = "Display";
    slices: Slice[] = [this.showModeToggle, this.modeFontSize, this.modeColor, this.showNotFound, this.showCounts, this.fontSize, this.fontColor, this.background, this.chipColor, this.excludeChipColor, this.notFoundColor, this.accentColor];
}

export const DEFAULT_SEARCH_TEXT = "Search";
export const DEFAULT_PENDING_TEXT = "Click Search to filter the report";

class SearchCard extends Card {
    requireSearch = new formattingSettings.ToggleSwitch({ name: "requireSearch", displayName: "Filter only when Search is clicked", value: true });
    buttonText = new formattingSettings.TextInput({ name: "buttonText", displayName: "Button label (tooltip)", value: DEFAULT_SEARCH_TEXT, placeholder: DEFAULT_SEARCH_TEXT });
    showButtonText = new formattingSettings.ToggleSwitch({ name: "showButtonText", displayName: "Show label next to icon", value: false });
    buttonColor = new formattingSettings.ColorPicker({ name: "buttonColor", displayName: "Button color (follows Accent color until set)", value: { value: "#118DFF" } });
    iconColor = new formattingSettings.ColorPicker({ name: "iconColor", displayName: "Icon and label color", value: { value: "#FFFFFF" } });
    showPendingHint = new formattingSettings.ToggleSwitch({ name: "showPendingHint", displayName: "Show hint while not applied", value: true });
    pendingText = new formattingSettings.TextInput({ name: "pendingText", displayName: "Hint text", value: DEFAULT_PENDING_TEXT, placeholder: DEFAULT_PENDING_TEXT });
    name = "search";
    displayName = "Search button";
    slices: Slice[] = [this.requireSearch, this.buttonText, this.showButtonText, this.buttonColor, this.iconColor, this.showPendingHint, this.pendingText];
}

class LayoutCard extends Card {
    showExpandButton = new formattingSettings.ToggleSwitch({ name: "showExpandButton", displayName: "Show expand (focus mode) button", value: true });
    adaptiveLayout = new formattingSettings.ToggleSwitch({ name: "adaptiveLayout", displayName: "Adapt layout to small sizes", value: true });
    name = "layout";
    displayName = "Layout";
    slices: Slice[] = [this.showExpandButton, this.adaptiveLayout];
}

export const DEFAULT_EMPTY_MESSAGE = "Enter values to see data";

class EmptyStateCard extends Card {
    emptyUntilSelected = new formattingSettings.ToggleSwitch({ name: "emptyUntilSelected", displayName: "Show no data until values are entered", value: false });
    showReaderToggle = new formattingSettings.ToggleSwitch({ name: "showReaderToggle", displayName: "Let readers switch this on or off", value: false });
    showMessage = new formattingSettings.ToggleSwitch({ name: "showMessage", displayName: "Show message while empty", value: true });
    messageText = new formattingSettings.TextInput({ name: "messageText", displayName: "Message text", value: DEFAULT_EMPTY_MESSAGE, placeholder: DEFAULT_EMPTY_MESSAGE });
    name = "emptyState";
    displayName = "Empty state";
    slices: Slice[] = [this.emptyUntilSelected, this.showReaderToggle, this.showMessage, this.messageText];
}

export class VisualFormattingSettingsModel extends Model {
    header = new HeaderCard();
    matching = new MatchingCard();
    input = new InputCard();
    search = new SearchCard();
    emptyState = new EmptyStateCard();
    layout = new LayoutCard();
    display = new DisplayCard();
    cards = [this.header, this.matching, this.input, this.search, this.emptyState, this.layout, this.display];
}

/** Hidden persisted state (not shown in the formatting pane). */
export interface PersistedState {
    tokens: string;     // JSON of Token[]
    exclude: boolean;
    signature: string;  // signature of the last filter this visual applied
}

export function readState(dataView: powerbi.DataView | undefined): PersistedState {
    const obj = dataView && dataView.metadata && dataView.metadata.objects && dataView.metadata.objects["state"];
    return {
        tokens: obj && typeof obj["tokens"] === "string" ? (obj["tokens"] as string) : "[]",
        exclude: obj ? obj["exclude"] === true : false,
        signature: obj && typeof obj["signature"] === "string" ? (obj["signature"] as string) : ""
    };
}
