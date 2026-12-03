// Outgoing response framing and cancellation from the V3 runtime probe.
export function outgoingSse(
  run: (send: (value: string) => void, comment: (value: string) => void) => Promise<void>,
  stop: () => void,
  headers: Record<string, string>,
) {
  const encoder = new TextEncoder();
  let cancelled = false;
  return new Response(new ReadableStream<Uint8Array>({
    start(controller) {
      const enqueue = (frame: string) => { if (!cancelled) controller.enqueue(encoder.encode(frame)); };
      const send = (value: string) => enqueue(`data: ${value}\n\n`);
      const comment = (value: string) => enqueue(`: ${value}\n\n`);
      void run(send, comment).then(
        () => { if (!cancelled) controller.close(); },
        error => { if (!cancelled) controller.error(error); },
      );
    },
    cancel() { cancelled = true; stop(); },
  }), { headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache, no-transform', ...headers } });
}

export async function* sseData(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let data: string[] = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      if (buffer.length > 2_000_000) throw new Error('Invalid native SSE frame');
      let lineEnd: number;
      while ((lineEnd = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, lineEnd).replace(/\r$/, '');
        buffer = buffer.slice(lineEnd + 1);
        if (!line && data.length) {
          yield data.join('\n');
          data = [];
        } else if (line.startsWith('data:')) {
          data.push(line.slice(5).replace(/^ /, ''));
        }
      }
      if (done) return;
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
