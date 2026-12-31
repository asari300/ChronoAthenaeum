# 自分だけがどこからでも見られるようにする

Cloudflare Workers に置き、Cloudflare Access のログインを通った本人だけに返します。

GitHub Pages は使いません。非公開で配れるのは GitHub Enterprise Cloud の組織だけです（[GitHub の説明](https://docs.github.com/en/enterprise-cloud@latest/pages/getting-started-with-github-pages/about-privately-published-github-pages-sites)）。

## 漏れない仕組み

- すべての要求が、先に `worker/index.ts` を通ります。Access の署名、宛先、メールアドレスのどれかが合わなければ 403 を返します。設定が終わるまでは、だれにも何も見えません。
- `workers.dev` でも独自ドメインでも同じ検査をします。プレビュー用の URL は作りません。
- 組み立ては非公開の WanderersStacks の Actions で行います。

## 準備（最初の1回）

1. **Cloudflare:** アカウントを作り、Zero Trust を無料プランで有効にします。支払い情報を求められることがあります。
2. **空の Worker:** Workers & Pages で `chrono-athenaeum` という名前の Worker を作ります。中身は初期の見本のままにします。
3. **ログイン:** その Worker の Access タブで「Protect this Worker behind Access」を選び、範囲を **All traffic** にします。許可するのは自分のメールアドレスだけにします。
4. **Worker の Secret:** Worker の Settings で、次の5つを Secret として入れます。

   | 名前 | 値 |
   | --- | --- |
   | `TEAM_DOMAIN` | `https://<チーム名>.cloudflareaccess.com` |
   | `POLICY_AUD` | Access のアプリケーションにある AUD タグ |
   | `ALLOWED_EMAIL` | ログインに使う自分のメールアドレス |
   | `STACKS_REPO` | `asari300/WanderersStacks` |
   | `GITHUB_TOKEN` | GitHub の fine-grained token。対象は WanderersStacks だけ、権限は Contents の Read and write だけ |

5. **配信用のトークン:** Cloudflare で「Edit Cloudflare Workers」のひな型から API トークンを作ります。WanderersStacks の Settings → Secrets and variables → Actions に、`CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` を Secret として入れます。
6. **開始:** 同じ画面の Variables に `CLOUDFLARE_READY` を `1` で作り、Actions の `deploy` を手で1回動かします。

### GitHub Actions が使えないとき

2026年12月31日の時点では、非公開リポジトリの Actions が「支払いの失敗、または利用上限」を理由に始まりませんでした。GitHub の Settings → Billing & plans で、どちらなのかを確かめてください。無料の枠を使い切っただけなら、次の月の枠で動きます。

それまでは、手元から配信できます。1〜4の準備が済んだら、`npx wrangler login` のあとに次を実行します。

```sh
npm run update-site && npm run deploy
```

## 確かめること

- ログインしていないブラウザで開くと、Access のログイン画面になる。
- ログインすると今日のページが出る。☆を押すと、WanderersStacks に `採点を保存` のコミットが増える。

## 費用と上限

| もの | 見込み | 無料の枠 |
| --- | --- | --- |
| Worker の要求 | 1日に数百回 | 1日10万回 |
| サイトのファイル | 1日に約50個ずつ増える | 1つの版で2万個 |
| GitHub Actions | 1回1〜2分、月に約60分 | 非公開リポジトリは月2,000分 |

ファイル数は、1年ほどで上限に近づきます。その前に、古い年を別に分けます。

GitHub の token には期限があります。切れると採点の保存だけが止まり、採点は端末に残ります。
