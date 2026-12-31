import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { transform } from "../app/transform.js";
import { loadTransformMapping } from "./helpers.js";

const mapping = loadTransformMapping();

function verbose(input, customMapping = mapping) {
  return transform(input, customMapping, { namingMode: "verbose" }).output;
}

describe("verbose step name length limit", () => {
  it("shortens long descriptors (issue #16)", () => {
    const input = `let
    Source = #"Person Incidents",
    #"Removed Other Columns" = Table.SelectColumns(Source,{"investigation_findings_reason"}),
    #"Added Custom" = Table.AddColumn(#"Removed Other Columns", "count", each 1, Int64.Type),
    #"Replaced Value" = Table.ReplaceValue(#"Added Custom",null,"< undefined >",Replacer.ReplaceValue,{"investigation_findings_reason"}),
    #"Sorted Rows" = Table.Sort(#"Replaced Value",{{"count", Order.Descending}})
in
    #"Sorted Rows"`;

    const output = verbose(input);
    assert.match(output, /\bKeepColumnsInvestig = Table\.SelectColumns/);
    assert.match(output, /\bReplaceInvestigFindings = Table\.ReplaceValue/);
    assert.match(output, /\bAddCount = /);
    assert.match(output, /\bSortCount = /);
  });

  it("keeps names within the limit whole", () => {
    const input = `let
    Source = Orders,
    #"Filtered Rows" = Table.SelectRows(Source, each [Department] = "Sales")
in
    #"Filtered Rows"`;

    assert.match(verbose(input), /\bFilterDepartment = /);
  });

  it("splits camelCase descriptors into words", () => {
    const input = `let
    Source = Orders,
    #"Removed Other Columns" = Table.SelectColumns(Source,{"CustomerIdentifierNumber"})
in
    #"Removed Other Columns"`;

    assert.match(verbose(input), /\bKeepColumnsCustomer = /);
  });

  it("cuts the first word to the remaining space", () => {
    const custom = { ...mapping, "Filtered Rows": "FilterRowsByCondition" };
    const input = `let
    Source = Orders,
    #"Filtered Rows" = Table.SelectRows(Source, each [Department] = "Sales")
in
    #"Filtered Rows"`;

    assert.match(verbose(input, custom), /\bFilterRowsByConditionDep = /);
  });

  it("falls back to the target name when no descriptor fits", () => {
    const custom = { ...mapping, "Filtered Rows": "FilterRowsByConditionLong" };
    const input = `let
    Source = Orders,
    #"Filtered Rows" = Table.SelectRows(Source, each [Department] = "Sales")
in
    #"Filtered Rows"`;

    assert.match(verbose(input, custom), /\bFilterRowsByConditionLong = /);
  });

  it("numbers names that collide after shortening", () => {
    const input = `let
    Source = Incidents,
    #"Removed Other Columns" = Table.SelectColumns(Source,{"investigation_findings_reason"}),
    #"Removed Other Columns1" = Table.SelectColumns(#"Removed Other Columns",{"investigation_findings_outcome"})
in
    #"Removed Other Columns1"`;

    const output = verbose(input);
    assert.match(output, /\bKeepColumnsInvestig1 = /);
    assert.match(output, /\bKeepColumnsInvestig2 = /);
  });
});
