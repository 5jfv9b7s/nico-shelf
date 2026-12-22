# OGP・Xカード

トップの`index.html`と共有ページ`public/share.html`のheadへOpen GraphとXの`summary_large_image`を出力します。Discord/Xへリンクを貼った際の、アプリ共通の紹介カードです。ログインやJavaScript実行を必要とせず、サーバーが返すHTMLに含まれます。SPA内の個人の画面・動画一覧に合わせた個別OGPは作りません。クエリ文字列や認証コールバックの値をmetadataへ取り込みません。

## 公開URL

- 公開先：`https://nico-shelf.shiokara-lab.workers.dev/`
- 画像：`/og/nico-shelf-v2.png`（1200×630 PNG。v1も保持）
- canonical・og:url・og:image・twitter:imageは絶対HTTPS URL。
- `VITE_SITE_URL`でビルド時にオリジンを変更できます。パス・クエリ・フラグメント・認証情報つきURLは拒否します。未設定なら既定の公開先です。wranglerの編集は不要です。
- 配信画像は採用済みアイコンと固定文言だけ。個人のライブラリ・Googleプロフィール・Supabase URL/キーは含めません。
- robots.txtは公開ページ・画像の取得を許可し、APIを巡回対象から外します。robots.txtをアクセス制御として使用しません。

## 画像の保守

`assets/brand/social-card.html`が固定レイアウトです。採用済み512pxアイコンを変更せず配置します。Noto Sans CJK JPとPlaywright/Chromeを利用できる環境で`node scripts/render-social-card.mjs`を実行すると画像を再生成できます。通常の`npm run build`はコミット済みPNGを配信し、Playwrightや追加フォントを要求しません。CIは同じレイアウトの確認用画像も作成します。

新しい画像へ切り替える場合は、PNGのファイル名をv3等へ変更し、`scripts/social-meta.mjs`の`SOCIAL_IMAGE_PATH`とindexの既定metadataを一緒に更新します。公開先を変えた場合、画像下端の表示ドメインもレイアウトで変更してください。プラットフォーム側のキャッシュがあるため、同じURLの画像上書きでは即時更新されない場合があります。

## 検証

ビルド後に`node scripts/check-social-preview.mjs`を実行します。ローカルのproduction previewへDiscordbot/TwitterbotのUser-Agentでアクセスし、JavaScript未実行でのHTML取得、公開PNGのHTTP 200・Content-Type・寸法、クエリ値を含まない共通metadataを検査します。これはDiscord/Xそのものへの投稿試験ではありません。

本番反映後は、公開URLと画像URLをログアウト状態で開き、Discord/Xの投稿作成欄へ公開URLを貼って表示を確認します。自動投稿はしません。Cloudflare側に独自のアクセス制限を設定している場合は、本番でも画像/トップが一般公開で取得できることを確認します。実表示・更新タイミングは各プラットフォームの取得/キャッシュ状況にも依存します。

仕様の参照：[Open Graph protocol](https://ogp.me/)、[Discord公式：リンクプレビューとDiscordbot](https://support.discord.com/hc/en-us/articles/42500550752919-About-Discord-Link-Previews-and-the-Discordbot)。

## v0.37.1：X未表示の再取得試験

共有用の公開URLは `/share` です。ソースは`public/share.html`で、CloudflareがHTML拡張子を省略する配信に合わせています。canonical・og:urlは共有ページ自身のURLです。トップページのcanonical・og:urlは従来どおりルートを指します。未知のクエリ文字列・認証コードを共有URLへ取り込みません。

Xでの投稿済みポスト・作成欄の未表示報告を受けました。調査時の本番では、TwitterbotのUser-AgentでHTML・robots.txt・1200×630 PNGの200応答を確認しましたが、X本体が取得できたかは未確認です。クエリを変えてもcanonical・og:url・画像URLは同じままでした。Xがそれを同じカードとして扱ったことまでは確認できていません。

本版は別のページURLと画像URLによる再取得を試せるようにします。タグの形式不備やX側のキャッシュが原因と断定したものではなく、本版のデプロイ後もX内での実表示確認が必要です。

新しい画像は`/og/nico-shelf-v2.png`。承認済みのv1と同じ画像内容で、v1も配信し続けます。`/og/*`だけに`Cache-Control: public, max-age=604800, immutable`を設定します。画像内容を変える場合はv3等へ必ず改名してください。HTML・認証/APIのキャッシュ設定は変更しません。

Cloudflareの静的アセットの既定値は`public, max-age=0, must-revalidate`であり、これ自体を不具合の原因とは判断しません。設定と重複ヘッダーの除去方法は[Cloudflare公式](https://developers.cloudflare.com/workers/static-assets/headers/)に従っています。

`npm run check:sharing`でルートと共有ページ、仮の認証クエリつきURL、v1/v2の画像を検査します。CIは`--browser`も指定し、JavaScript無効のPC/スマホ幅で画像表示、横はみ出し、アプリを開くリンクを確認します。このローカル検査やUser-Agentの変更を「Xで表示確認済み」と扱いません。
