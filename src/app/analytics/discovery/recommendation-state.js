export const RECOMMENDATION_FIELDS = Object.freeze({
  voice: '歌唱者',
  tag: '保存済みタグ',
  producer: '作り手',
  uploader: '投稿者',
});
export const recommendationConfig = () => ({
  playlistId: '',
  fields: ['voice', 'tag', 'producer'],
  diversity: 0.35,
  limit: 20,
  useLikes: false,
});
export const recommendationDefaults = () => ({
  pool: null,
  feedback: [],
  config: recommendationConfig(),
  result: null,
  stale: false,
  busy: false,
  error: '',
  notice: '',
  page: 0,
  stored: false,
  dirty: false,
});
