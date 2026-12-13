import { parseCandidates, rankCandidates } from './recommendations.js';
self.onmessage = async ({ data }) => {
  if (
    data?.schemaVersion !== 1 ||
    !Number.isSafeInteger(data.generation) ||
    typeof data.jobId !== 'string'
  )
    return;
  const send = (type, payload) =>
    self.postMessage({
      schemaVersion: 1,
      generation: data.generation,
      jobId: data.jobId,
      type,
      payload,
    });
  try {
    if (data.type === 'import')
      send('result', parseCandidates(data.payload.text, data.payload.source));
    else if (data.type === 'rank')
      send(
        'result',
        await rankCandidates(
          data.payload.library,
          data.payload.pool,
          data.payload.config,
          data.payload.feedback,
        ),
      );
    else throw Error('対応しない操作です');
  } catch (e) {
    send('error', { message: e instanceof Error ? e.message : '候補を処理できませんでした' });
  }
};
