export const CLOCK = Symbol('CLOCK');

/** Services never call Date.now() directly: the server clock is authoritative and tests inject a fixed one. */
export interface Clock {
  now(): Date;
}

export const systemClock: Clock = { now: () => new Date() };
