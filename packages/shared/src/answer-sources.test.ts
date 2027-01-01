import { describe, expect, test } from "bun:test";
import { uniqueAnswerSources } from "./answer-sources";

describe("answer sources", () => {
  test("shows each file once when several excerpts came from it", () => {
    const sources = uniqueAnswerSources([
      { sourceId: 1, title: "kenneth-nnadi-career-knowledge-base.md" },
      { sourceId: 1, title: "kenneth-nnadi-career-knowledge-base.md" },
      { sourceId: 2, title: "Kenneth_Nnadi_Finance_CV.pdf" },
      { sourceId: 2, title: "Kenneth_Nnadi_Finance_CV.pdf" },
      { sourceId: 1, title: "kenneth-nnadi-career-knowledge-base.md" },
      { sourceId: 3, title: "Kenneth_Nnadi_Finance_CV.pdf" },
    ]);
    expect(sources.map((source) => source.title)).toEqual([
      "kenneth-nnadi-career-knowledge-base.md",
      "Kenneth_Nnadi_Finance_CV.pdf",
    ]);
  });
});
