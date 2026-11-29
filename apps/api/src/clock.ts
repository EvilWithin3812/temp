/** Current time. Injected into services so tests can move time (e.g. the 3-day SOLD window). */
export type Clock = () => Date;

export const systemClock: Clock = () => new Date();
