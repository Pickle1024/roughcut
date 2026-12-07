export type Anchor = {
  path: string;
  text: string;
  xPct: number;
  yPct: number;
  rect: { left: number; top: number; width: number; height: number };
};

export type SpikeComment = {
  id: string;
  authorName: string;
  body: string;
  anchor: Anchor;
  createdAt: string;
};

type Store = { comments: SpikeComment[] };

const g = globalThis as typeof globalThis & { __roughcutSpikeStore?: Store };
g.__roughcutSpikeStore ??= { comments: [] };

const store = g.__roughcutSpikeStore;

export function listSpikeComments(): SpikeComment[] {
  return [...store.comments];
}

export function addSpikeComment(comment: SpikeComment): void {
  store.comments.push(comment);
}
