import {
  eventsAfterCursor,
  isInterimEvent,
  shouldPersistEvent,
  type SessionEventEnvelope,
  type SessionEventPayload,
} from "@conversation-assistant/realtime-protocol";
import { randomUUID } from "node:crypto";
import type { EntityId } from "../db/ids";

export class SessionEventLog {
  private sequence = 0;
  private readonly events: SessionEventEnvelope[] = [];

  constructor(private sessionId: EntityId) {}

  setSessionId(sessionId: EntityId): void {
    this.sessionId = sessionId;
  }

  append(payload: SessionEventPayload): SessionEventEnvelope {
    this.sequence += 1;
    const envelope: SessionEventEnvelope = {
      sessionId: this.sessionId,
      eventId: randomUUID(),
      sequence: this.sequence,
      serverTimestamp: new Date().toISOString(),
      payload,
    };
    this.events.push(envelope);
    if (this.events.length > 500) {
      const firstDurable = this.events.findIndex(
        (event) => !isInterimEvent(event.payload.type),
      );
      if (firstDurable > 0) {
        this.events.splice(0, firstDurable);
      }
    }
    return envelope;
  }

  replayAfter(lastAcknowledgedSequence: number): SessionEventEnvelope[] {
    return eventsAfterCursor(this.events, lastAcknowledgedSequence).filter(
      (event) => shouldPersistEvent(event.payload.type) || event.sequence === this.sequence,
    );
  }

  latestSequence(): number {
    return this.sequence;
  }

  restore(events: SessionEventEnvelope[]): void {
    this.events.length = 0;
    this.sequence = 0;
    for (const event of events) {
      this.events.push(event);
      if (event.sequence > this.sequence) {
        this.sequence = event.sequence;
      }
    }
  }

  durableEvents(): SessionEventEnvelope[] {
    return this.events.filter((event) => shouldPersistEvent(event.payload.type));
  }
}
