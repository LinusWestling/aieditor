import { EventEmitter } from 'node:events';
import type { EventMap, EventTopic } from '@aieditor/shared';

type Listener = <T extends EventTopic>(topic: T, data: EventMap[T], seq: number) => void;

/** In-process typed event bus. The WS server fans events out to subscribed clients. */
export class EventBus {
  #seq = 0;
  #ee = new EventEmitter();

  emit<T extends EventTopic>(topic: T, data: EventMap[T]): void {
    this.#seq += 1;
    this.#ee.emit('event', topic, data, this.#seq);
  }

  onAny(listener: Listener): () => void {
    this.#ee.on('event', listener);
    return () => this.#ee.off('event', listener);
  }
}
