import { DataSource } from "typeorm";
import { loadConfig } from "../config";
import {
  BillingEventEntity,
  EntitlementEntity,
  KnowledgeChunkEntity,
  KnowledgeSourceEntity,
  KnowledgeSourceVersionEntity,
  SessionEntity,
  SessionEventEntity,
  SessionKnowledgeSourceEntity,
  SessionRecordingEntity,
  TranscriptSegmentEntity,
  TranslationEntity,
  UsageRecordEntity,
  UserEntity,
} from "./entities";

export function createDataSource(
  databaseUrl = loadConfig().databaseUrl,
): DataSource {
  return new DataSource({
    type: "postgres",
    url: databaseUrl,
    entities: [
      UserEntity,
      SessionEntity,
      SessionEventEntity,
      TranscriptSegmentEntity,
      UsageRecordEntity,
      KnowledgeSourceEntity,
      KnowledgeChunkEntity,
      KnowledgeSourceVersionEntity,
      SessionKnowledgeSourceEntity,
      TranslationEntity,
      SessionRecordingEntity,
      EntitlementEntity,
      BillingEventEntity,
    ],
    synchronize: false,
  });
}
