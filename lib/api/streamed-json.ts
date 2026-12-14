const CHUNK_BYTES = 64 * 1024;

/**
 * JSON response sent as a stream, for large payloads. Vercel caps a buffered
 * function response at 4.5 MB; streamed responses are exempt. Compression is
 * left to the server/CDN.
 */
export function streamedJson(data: unknown, headers: Record<string, string> = {}) {
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    let offset = 0;
    const body = new ReadableStream<Uint8Array>({
        pull(controller) {
            controller.enqueue(bytes.subarray(offset, offset + CHUNK_BYTES));
            offset += CHUNK_BYTES;
            if (offset >= bytes.length) controller.close();
        },
    });
    return new Response(body, { headers: { ...headers, 'Content-Type': 'application/json' } });
}
