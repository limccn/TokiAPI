// 非流式上游 body 空闲超时读取（Phase 3B：统一 convert 与 verbatim 两条路径的 reader/timer 循环）。
// 逐 chunk 重置计时，超时取消上游读并显式抛出 `"Upstream body idle timeout"`，
// 防止 reader.cancel() 让挂起的 read() 以 done 结束而静默返回截断字节。

async function readTextWithIdleTimer(
  body: ReadableStream<Uint8Array>,
  timeoutMs: number,
): Promise<string> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  let idleTimedOut = false;
  for (;;) {
    const timer = setTimeout(() => {
      idleTimedOut = true;
      void reader.cancel(new Error("idle timeout")).catch(() => {});
    }, timeoutMs);
    let result: ReadableStreamReadResult<Uint8Array>;
    try {
      result = await reader.read();
    } finally {
      clearTimeout(timer);
    }
    if (idleTimedOut) {
      throw new Error("Upstream body idle timeout");
    }
    if (result.done) {
      break;
    }
    chunks.push(result.value);
    total += result.value.length;
  }
  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.length;
  }
  return new TextDecoder().decode(buffer);
}

/** 非流式 JSON 体读取（含空闲超时保护）。 */
export async function readJsonBodyWithIdleTimeout(
  resp: Response,
  timeoutMs: number | undefined,
): Promise<unknown> {
  if (timeoutMs === undefined || resp.body === null) {
    return resp.json();
  }
  return JSON.parse(await readTextWithIdleTimer(resp.body, timeoutMs));
}

/** 非流式原始文本体读取（verbatim 路径零重序列化，含空闲超时保护）。 */
export async function readTextBodyWithIdleTimeout(
  resp: Response,
  timeoutMs: number | undefined,
): Promise<string> {
  if (timeoutMs === undefined || resp.body === null) {
    return resp.text();
  }
  return readTextWithIdleTimer(resp.body, timeoutMs);
}
