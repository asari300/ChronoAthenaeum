# 自分だけがどこからでも見られるようにする

Cloudflare Workers に置き、Cloudflare Access のログインを通った本人だけに返します。

GitHub Pages は使いません。非公開で配れるのは GitHub Enterprise Cloud の組織だけです（[GitHub の説明](https://docs.github.com/en/enterprise-cloud@latest/pages/getting-started-with-github-pages/about-privately-published-github-pages-sites)）。

## 漏れない仕組み

- すべての要求が、先に `worker/index.ts` を通ります。Cloudflare Access の署名、宛先、メールアドレスのどれかが合わなければ 403 を返します。設定が終わるまでは、だれにも何も見えません。
- `workers.dev` でも独自ドメインでも同じ検査をします。プレビュー用の URL は作りません。
- 組み立ては、非公開の WanderersStacks の Actions から、自分のランナーで行います。

## 準備（最初の1回）

1. **Cloudflare:** アカウントを作り、Zero Trust を無料プランで有効にします。支払い情報を求められることがあります。
2. **空の Worker:** Workers & Pages で `chrono-athenaeum` という名前の Worker を作ります。中身は初期の見本のままにします。
3. **ログイン:** その Worker の Access タブで「Protect this Worker behind Access」を選び、範囲を **All traffic** にします。ポリシーは「Cloudflare アカウント」（このアカウントのメンバーだけ）か、自分のメールアドレスだけの許可にします。
4. **Worker の Secret:** Worker の Settings で、次の4つを入れます。種類は必ず **Secret** にします。Text で入れると、次の配信で消えます。

   | 名前 | 値 |
   | --- | --- |
   | `ALLOWED_EMAIL` | 3 のログインに使う自分のメールアドレス。「Cloudflare アカウント」のポリシーなら、Cloudflare に登録したもの |
   | `TEAM_DOMAIN` | `https://<チーム名>.cloudflareaccess.com`。Zero Trust の Settings にあるチーム名 |
   | `POLICY_AUD` | Zero Trust の Access controls → Applications でこの Worker の Edit を開き、Additional settings にある Application Audience (AUD) Tag |
   | `GITHUB_TOKEN` | GitHub の fine-grained token。対象は WanderersStacks だけ、権限は Contents の Read and write だけ |

   Access の設定を作り直すと `POLICY_AUD` も変わります。そのときは入れ直してください。

5. **配信用のトークン:** Cloudflare で「Edit Cloudflare Workers」のひな型から API トークンを作ります。WanderersStacks の Settings → Secrets and variables → Actions に、`CLOUDFLARE_API_TOKEN` と `CLOUDFLARE_ACCOUNT_ID` を Secret として入れます。
6. **ランナー:** 下の「自分のランナー」を済ませます。
7. **開始:** 同じ画面の Variables に `CLOUDFLARE_READY` を `1` で作り、Actions の `deploy` を手で1回動かします。

### 自分のランナー

配信の処理は、目印が `self-hosted`、`linux`、`chrono` のランナーで動きます。WanderersStacks の Settings → Actions → Runners → New self-hosted runner に出る手順で登録し、追加のラベルを聞かれたら `chrono` と入れます。

**登録するのは WanderersStacks だけです。** 公開の ChronoAthenaeum に登録すると、他人の pull request に含まれる処理が、そのパソコンで動くおそれがあります（[GitHub の注意](https://docs.github.com/en/actions/reference/security/secure-use)）。

| 必要なもの | 条件 |
| --- | --- |
| OS | 64ビットの Linux（x64 か ARM64）。glibc 2.35 以上。Raspberry Pi OS は 12（Bookworm）以降、Ubuntu は 22.04 以降。WSL2 も可 |
| git | 2.30 以上。SHA-256 形式のリポジトリを扱うため |
| ランナー | 2.327.1 以上。ふだんは自動で更新される |
| Node.js | 入れなくてよい。処理の中で 24 を取り寄せる |
| 空き容量 | 2GB ほど |
| 通信 | 外向きの HTTPS だけ。GitHub、npm、Cloudflare に届くこと。外から入る穴は開けない |

朝5時から6時に電源が入っているようにします。止まっていた分は、24時間以内に起動すれば順番に動きます。

### ランナーを使わないとき

手元からも配信できます。1〜4の準備が済んだら、`npx wrangler login` のあとに次を実行します。

```sh
npm run update-site && npm run deploy
```

## 確かめること

- ログインしていないブラウザで開くと、Access のログイン画面になる。
- ログインすると今日のページが出る。☆を押すと、WanderersStacks に `採点を保存` のコミットが増える。
- 学習カードをひと回り解くと、`学習の進み具合を保存` のコミットが増える（1問ごとには増えない）。

### ログインしても開けないとき

「このサイトは所有者だけが見られます。」の下に理由が出ます。

| 理由 | 直すところ |
| --- | --- |
| Worker の Secret が足りません | 出た名前の Secret を足す |
| POLICY_AUD が合っていません | AUD タグを写し直す |
| TEAM_DOMAIN を確かめてください | チーム名を確かめる |
| メールアドレスが ALLOWED_EMAIL と違います | ログインに使ったアドレスに直す |
| Cloudflare Access のログインを通っていません | 3 の Access が有効か、範囲が All traffic かを見る |

## 費用と上限

| もの | 見込み | 無料の枠 |
| --- | --- | --- |
| Worker の要求 | 1日に数百回 | 1日10万回 |
| サイトのファイル | 1日に約50個ずつ増える | 1つの版で2万個 |
| GitHub Actions | 毎朝1回 | 自分のランナーで動かす分は、月2,000分の枠を使わない |

ファイル数は、1年ほどで上限に近づきます。その前に、古い年を別に分けます。

自分のランナーにも1分ごとの料金をかける案が2025年12月に出ましたが、延期され、2026年12月末の時点では無料です。

GitHub の token には期限があります。切れると採点と学習の進み具合の保存だけが止まり、どちらも端末に残ります。新しい token に替えて開き直すと送られます。

## ファイルの数

無料の枠では、1つの版に置けるファイルが2万個までです。`npm run build` の最後に、最新の45日より古い日のページと、検索の細かいデータを、まとまりごとに1つのファイルへ入れます（`scripts/pack.mjs`）。アドレス、採点、リンクは変わりません。Worker と `npm run serve` が、まとまりから取り出して返します。

- 1万5千個を超えると、組み立ての最後に注意が出ます。
- まとめるのをやめるときは、`package.json` の `build` から `node scripts/pack.mjs` を外します。
