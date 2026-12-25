// Client-side FIFO mutex serializing `POST /api/tokimeki/attach` -> `WebSocket("/api/tokimeki/ws")`
// handshakes across concurrent multi-pane terminals so panes never overwrite each other's
// single `tokimeki_attach` HttpOnly cookie.
// Uses a zero-overhead fast path when uncontended so single-pane connects add no extra ticks.

let locked = false;
const waiters: Array<() => void> = [];

export async function withAttachLock<T>(task: () => Promise<T>): Promise<T> {
  if (locked) {
    await new Promise<void>((resolve) => {
      waiters.push(resolve);
    });
  }
  locked = true;
  try {
    return await task();
  } finally {
    const next = waiters.shift();
    if (next) {
      next();
    } else {
      locked = false;
    }
  }
}
