// Synchronous event bus with listener isolation (contracts/module-contracts.md §2).

export class EventBus {
  constructor() {
    this.listeners = new Map();
  }

  on(event, handler) {
    if (typeof handler !== 'function') return () => {};
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(handler);
    return () => this.off(event, handler);
  }

  off(event, handler) {
    const set = this.listeners.get(event);
    if (!set) return;
    set.delete(handler);
    if (set.size === 0) this.listeners.delete(event);
  }

  emit(event, payload) {
    const set = this.listeners.get(event);
    if (!set || set.size === 0) return;
    const snapshot = Array.from(set);
    for (const handler of snapshot) {
      try {
        handler(payload);
      } catch (error) {
        // Listener errors never break other listeners or the game loop.
        // eslint-disable-next-line no-console
        console.error(`[EventBus] listener for "${event}" failed:`, error);
      }
    }
  }

  clear(event) {
    if (event === undefined) this.listeners.clear();
    else this.listeners.delete(event);
  }
}
