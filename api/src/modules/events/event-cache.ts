import { EventSummary } from './events.types';

export const EVENT_CACHE = Symbol('EVENT_CACHE');
export type LoadEvent = () => Promise<EventSummary>;

export interface EventCache {
  remember(eventId: string, load: LoadEvent): Promise<EventSummary>;
  invalidate(eventId: string): Promise<void>;
}
