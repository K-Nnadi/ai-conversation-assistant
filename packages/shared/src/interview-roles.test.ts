import { describe, expect, test } from "bun:test";
import {
  INTERVIEW_ROLE_FAMILIES,
  INTERVIEW_ROLE_OPTIONS,
  findInterviewRoleFamily,
  interviewRoleGuidance,
  rolesForFamily,
} from "./interview-roles";

describe("interview role catalog", () => {
  test("includes fields beyond software", () => {
    const names = INTERVIEW_ROLE_FAMILIES.map((family) => family.name);
    expect(names).toContain("Healthcare");
    expect(names).toContain("Education");
    expect(names).toContain("Finance and accounting");
    expect(INTERVIEW_ROLE_OPTIONS).toContain("Registered nurse");
    expect(INTERVIEW_ROLE_OPTIONS).toContain("Teacher");
    expect(INTERVIEW_ROLE_OPTIONS).toContain("Backend engineer");
  });

  test("finds the parent field for a listed child role", () => {
    expect(findInterviewRoleFamily("Registered nurse")).toBe("Healthcare");
    expect(findInterviewRoleFamily("Backend engineer")).toBe(
      "Software and engineering",
    );
    expect(findInterviewRoleFamily("ICU nurse")).toBe("");
  });

  test("adds custom child roles under a family", () => {
    expect(rolesForFamily("Healthcare", ["ICU nurse"])).toContain("ICU nurse");
    expect(rolesForFamily("Healthcare", ["ICU nurse"])).toContain(
      "Registered nurse",
    );
  });

  test("adapts guidance to the chosen field and role", () => {
    const nurse = interviewRoleGuidance("Healthcare", "Registered nurse");
    expect(nurse).toContain("Registered nurse");
    expect(nurse).toContain("Healthcare");
    expect(nurse).toContain("patient safety");
    expect(nurse).toContain("Do not answer as if every interview were a software interview");

    const custom = interviewRoleGuidance("Healthcare", "ICU nurse");
    expect(custom).toContain("ICU nurse");
    expect(custom).toContain("patient safety");
  });
});
