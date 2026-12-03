import { requireRecord, AnalysisError } from '../core/contracts.js';
import { fixedScaling } from './processing.js';
export function datasetDefaults() {
  return {
    schemaVersion: 1,
    name: '分析用データセット',
    scope: {
      publishedFrom: '',
      publishedTo: '',
      addedFrom: '',
      addedTo: '',
      addedPlaylist: '',
      tag: '',
      producer: '',
      uploader: '',
      ratingMin: '',
      viewsMin: '',
    },
    preprocessing: {
      missing: 'method',
      transform: 'method',
      scale: 'method',
      categoryMin: 3,
      categoryLimit: 40,
      binning: 'manual',
      binCount: 4,
    },
    referenceDate: new Date().toISOString().slice(0, 10),
  };
}
const fail = (message) => {
  throw new AnalysisError('INVALID_DATASET_DEFINITION', message);
};
export function validDate(value) {
  return (
    typeof value === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value + 'T00:00:00Z')) &&
    new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value
  );
}
export function validateDefinition(input, method) {
  requireRecord(input, 'データセット定義');
  requireRecord(input.scope, '絞り込み');
  requireRecord(input.preprocessing, '前処理');
  const d = datasetDefaults();
  if (input.schemaVersion !== 1) fail('データセット定義の版が対応していません');
  if (typeof input.name !== 'string' || !input.name.trim() || input.name.length > 80)
    fail('名前は1〜80文字にしてください');
  if (
    !validDate(input.referenceDate) ||
    input.referenceDate < '2000-01-01' ||
    input.referenceDate > '2100-12-31'
  )
    fail('基準日は2000〜2100年の有効な日付にしてください');
  d.name = input.name.trim();
  d.referenceDate = input.referenceDate;
  for (const key of Object.keys(d.scope)) {
    const v = input.scope[key];
    if (typeof v !== 'string' || v.length > 200)
      fail('絞り込みの値は200文字以内の文字列にしてください');
    d.scope[key] = v.trim();
  }
  for (const prefix of ['published', 'added']) {
    const a = d.scope[prefix + 'From'],
      b = d.scope[prefix + 'To'];
    if ((a && !validDate(a)) || (b && !validDate(b)) || (a && b && a > b))
      fail('期間の開始日と終了日を確認してください');
  }
  for (const [key, max] of [
    ['ratingMin', 5],
    ['viewsMin', 1e12],
  ]) {
    const v = d.scope[key];
    if (v !== '' && (!Number.isFinite(Number(v)) || Number(v) < 0 || Number(v) > max))
      fail('最低評価は0〜5、最低再生数は0〜1兆にしてください');
  }
  const p = input.preprocessing;
  for (const [key, allowed] of Object.entries({
    missing: ['method', 'complete'],
    transform: ['method', 'raw', 'log-counts'],
    scale: ['method', 'standard', 'minmax', 'robust'],
    binning: ['manual', 'width', 'quantile'],
  })) {
    if (!allowed.includes(p[key])) fail('前処理の選択値が正しくありません');
    d.preprocessing[key] = p[key];
  }
  for (const [key, min, max] of [
    ['categoryMin', 1, 1000],
    ['categoryLimit', 1, 40],
    ['binCount', 2, 10],
  ]) {
    if (!Number.isInteger(p[key]) || p[key] < min || p[key] > max)
      fail('カテゴリ頻度・上限・区間数を指定範囲で入力してください');
    d.preprocessing[key] = p[key];
  }
  if (fixedScaling(method) && p.scale !== 'method')
    fail('この手法の尺度処理は手法標準にしてください');
  if (method === 'rules' && (p.transform !== 'method' || p.missing !== 'method'))
    fail('相関ルールは元の数値の区間化を使います。変換と欠損は手法標準にしてください');
  return d;
}
