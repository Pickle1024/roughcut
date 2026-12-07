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

const g = globalThis as typeof globalThis & { __roughcutStore?: Store };
g.__roughcutStore ??= { comments: [] };

const store = g.__roughcutStore;

export function listComments(): SpikeComment[] {
  return [...store.comments];
}

export function addComment(comment: SpikeComment): void {
  store.comments.push(comment);
}
