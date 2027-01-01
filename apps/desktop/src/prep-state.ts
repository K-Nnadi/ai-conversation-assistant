import type { SessionMode } from "@conversation-assistant/shared";
import {
  findInterviewRoleFamily,
  sessionModeSchema,
} from "@conversation-assistant/shared";
import {
  normalizeDefaultSourceIds,
  normalizeSourceIds,
} from "./default-sources";

export interface PrepState {
  draftId: number | null;
  name: string;
  description: string;
  mode: SessionMode;
  interviewRole: string;
  interviewRoleFamily: string;
  sourceLanguage: string;
  readingLanguage: string;
  answerLanguage: string;
  translationMode: "off" | "questions" | "full";
  selectedSourceIds: number[];
  defaultSourceIds: number[];
  recordAudio: boolean;
  saveHistory: boolean;
  proceedWithoutFailedSources: boolean;
  proceedWithoutContext: boolean;
}

const STORAGE_KEY = "conversation-assistant-prep";

export const emptyPrepState: PrepState = {
  draftId: null,
  name: "",
  description: "",
  mode: "technical_qa",
  interviewRole: "",
  interviewRoleFamily: "",
  sourceLanguage: "auto",
  readingLanguage: "en",
  answerLanguage: "en",
  translationMode: "off",
  selectedSourceIds: [],
  defaultSourceIds: [],
  recordAudio: false,
  saveHistory: false,
  proceedWithoutFailedSources: false,
  proceedWithoutContext: false,
};

export function loadPrepState(): PrepState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return { ...emptyPrepState };
    }
    const parsed = JSON.parse(raw) as Partial<PrepState>;
    return {
      draftId:
        typeof parsed.draftId === "number" && Number.isInteger(parsed.draftId)
          ? parsed.draftId
          : null,
      name: typeof parsed.name === "string" ? parsed.name : "",
      description: typeof parsed.description === "string" ? parsed.description : "",
      mode: sessionModeSchema.safeParse(parsed.mode).success
        ? (parsed.mode as SessionMode)
        : "technical_qa",
      interviewRole:
        typeof parsed.interviewRole === "string" ? parsed.interviewRole : "",
      interviewRoleFamily:
        typeof parsed.interviewRoleFamily === "string" &&
        parsed.interviewRoleFamily.trim()
          ? parsed.interviewRoleFamily
          : findInterviewRoleFamily(
              typeof parsed.interviewRole === "string" ? parsed.interviewRole : "",
            ),
      sourceLanguage:
        typeof parsed.sourceLanguage === "string" ? parsed.sourceLanguage : "auto",
      readingLanguage:
        typeof parsed.readingLanguage === "string" ? parsed.readingLanguage : "en",
      answerLanguage:
        typeof parsed.answerLanguage === "string" ? parsed.answerLanguage : "en",
      translationMode: parsed.translationMode ?? "off",
      selectedSourceIds: normalizeSourceIds(parsed.selectedSourceIds),
      defaultSourceIds: normalizeDefaultSourceIds(parsed.defaultSourceIds),
      recordAudio: parsed.recordAudio === true,
      saveHistory: parsed.saveHistory === true,
      proceedWithoutFailedSources: parsed.proceedWithoutFailedSources === true,
      proceedWithoutContext: parsed.proceedWithoutContext === true,
    };
  } catch {
    return { ...emptyPrepState };
  }
}

export function savePrepState(state: PrepState): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}
