import { DataSource } from "typeorm";
import { loadConfig } from "../config";
import {
  BillingEventEntity,
  EntitlementEntity,
  SessionEntity,
  SessionEventEntity,
  TranscriptSegmentEntity,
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
      EntitlementEntity,
      BillingEventEntity,
    ],
    synchronize: false,
  });
}
