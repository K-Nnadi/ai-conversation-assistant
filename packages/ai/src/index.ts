/**
 * Provider interfaces reserved for Phase 2+.
 * Desktop clients never hold provider credentials.
 */
export interface TranscriptionProvider {
  readonly name: string;
}

export interface TranslationProvider {
  readonly name: string;
}

export interface QuestionDetector {
  readonly name: string;
}

export interface KnowledgeRetriever {
  readonly name: string;
}

export interface AnswerProvider {
  readonly name: string;
}
