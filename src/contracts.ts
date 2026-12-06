import { randomUUID } from 'node:crypto';
import { z } from 'zod';
export const envelope = z.object({eventId:z.uuid(),eventType:z.string().min(1),schemaVersion:z.literal(1),occurredAt:z.iso.datetime(),correlationId:z.uuid(),causationId:z.uuid().nullable(),aggregateId:z.string(),aggregateVersion:z.number().int().positive(),payload:z.record(z.string(),z.unknown())});
export type Event = z.infer<typeof envelope>;
export function event(type:string, aggregateId:string, payload:Record<string,unknown>, correlationId:string=randomUUID()):Event { return envelope.parse({eventId:randomUUID(),eventType:type,schemaVersion:1,occurredAt:new Date().toISOString(),correlationId,causationId:null,aggregateId,aggregateVersion:1,payload}); }
export function retryDelay(attempt:number) { return Math.min(60_000,1000*2**Math.min(attempt,6)); }

