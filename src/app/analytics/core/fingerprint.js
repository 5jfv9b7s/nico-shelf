import { AnalysisError } from './contracts.js';
// Conservative in-memory fingerprint: all supplied JSON fields and their row order.
export function prepareDataset(rows, maxBytes = 25 * 1024 * 1024) {
  if (!Array.isArray(rows))
    throw new AnalysisError('INVALID_DATASET', '分析データは配列で指定してください');
  let scalarBytes = 0,
    nodes = 0;
  const encoder = new TextEncoder();
  const seen = new Set();
  function stable(value, depth = 0) {
    if (++nodes > 1000000)
      throw new AnalysisError('DATASET_TOO_LARGE', '分析データの項目数が多すぎます');
    if (typeof value === 'string') {
      scalarBytes += encoder.encode(value).length;
      if (scalarBytes > maxBytes)
        throw new AnalysisError('DATASET_TOO_LARGE', '分析データは25MB以内にしてください');
    }
    if (typeof value === 'number' && !Number.isFinite(value))
      throw new AnalysisError('INVALID_DATASET', '非有限の数値は分析データに含められません');
    if (depth > 40) throw new AnalysisError('INVALID_DATASET', 'データの入れ子が深すぎます');
    if (value === null || typeof value !== 'object') {
      if (typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint')
        throw new AnalysisError('INVALID_DATASET', 'JSONで表せない分析データです');
      return value;
    }
    if (!Array.isArray(value) && ![Object.prototype, null].includes(Object.getPrototypeOf(value)))
      throw new AnalysisError('INVALID_DATASET', 'JSONの配列とオブジェクトを使ってください');
    if (Object.values(Object.getOwnPropertyDescriptors(value)).some((d) => d.get || d.set))
      throw new AnalysisError('INVALID_DATASET', '計算処理を持つデータは使えません');
    if (seen.has(value)) throw new AnalysisError('INVALID_DATASET', '循環参照を持つ分析データです');
    seen.add(value);
    const result = Array.isArray(value)
      ? value.map((x) => stable(x, depth + 1))
      : Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, stable(value[key], depth + 1)]),
        );
    seen.delete(value);
    return result;
  }
  const json = JSON.stringify(stable(rows));
  const bytes = new TextEncoder().encode(json);
  if (bytes.length > maxBytes)
    throw new AnalysisError('DATASET_TOO_LARGE', '分析データは25MB以内にしてください');
  return { rows: JSON.parse(json), bytes };
}
export async function fingerprintPrepared(prepared) {
  const digest = await crypto.subtle.digest('SHA-256', prepared.bytes);
  return (
    'sha256:' + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
  );
}

export const datasetFingerprint = async (rows, maxBytes) =>
  fingerprintPrepared(prepareDataset(rows, maxBytes));
