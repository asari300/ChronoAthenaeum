"""言葉の地図のもとを作る（語源、意味の近さ、一緒に使う語）。使い方と出どころは docs/map.md。

    python3 -I lab/map/words.py <資料のフォルダ> <辞典のフォルダ> <書き出す先>

資料のフォルダ:
    conceptnet/nb.txt    ConceptNet Numberbatch 19.08 のうち使う言語の行（CC BY-SA 4.0）
    conceptnet/etym.tsv  ConceptNet 5.7 の語源の行（Wiktionary から抽出、CC BY-SA 4.0）
    conceptnet/ja.tsv    日本語の語と、ConceptNet での線の数。よく使う語かどうかの目安
    ud/UD_*/*.conllu     Universal Dependencies のツリーバンク
"""
import collections, glob, json, math, os, re, sys, unicodedata

import numpy as np

DATA, DICT, OUT = sys.argv[1:4]
BANKS = {
    'en': ['English-EWT', 'English-GUM'], 'de': ['German-GSD', 'German-HDT'], 'fr': ['French-GSD'],
    'es': ['Spanish-AnCora'], 'ru': ['Russian-SynTagRus', 'Russian-Taiga'], 'tr': ['Turkish-BOUN', 'Turkish-Kenet'],
    'el': ['Greek-GDT', 'Greek-GUD'], 'grc': ['Ancient_Greek-Perseus', 'Ancient_Greek-PROIEL'], 'ja': ['Japanese-GSDLUW'],
}
LANGS = list(BANKS)
TOP = 3000          # 頻度の高い語をここまで。辞典の見出しは、別に全部入れる
SAME, CROSS = 8, 2  # 同じ言語の近い語、ほかの言語ごとの近い語
SAME_MIN, CROSS_MIN = 0.40, 0.55
CONTENT = {'NOUN', 'VERB', 'ADJ', 'ADV'}


def plain(word, lang):
    """ConceptNet のつづりに合わせる。小文字にし、ギリシャ語の記号を落とす。"""
    if lang == 'tr':
        word = word.replace('İ', 'i').replace('I', 'ı')
    word = unicodedata.normalize('NFC', word).casefold().replace(' ', '_')
    if lang in ('el', 'grc'):
        word = ''.join(c for c in unicodedata.normalize('NFD', word) if not unicodedata.combining(c))
        word = unicodedata.normalize('NFC', word).replace('ς', 'σ')
    return word


def lemma_of(lemma, pos, lang):
    lemma = unicodedata.normalize('NFC', lemma)
    if lang == 'tr' and pos == 'VERB' and not re.search(r'm[ae]k$', lemma):  # トルコ語の動詞は -mak / -mek の形で引く
        vowels = [c for c in lemma if c in 'aıoueiöü']
        lemma += 'mak' if vowels and vowels[-1] in 'aıou' else 'mek'
    if lang == 'de' and pos == 'NOUN':
        return lemma[:1].upper() + lemma[1:]
    return lemma if pos == 'PROPN' else lemma.lower()


ok = {
    'ja': re.compile(r'^[\u3041-\u30ff\u4e00-\u9fff々ー]{1,8}$'), 'ru': re.compile(r'^[а-яё-]{2,}$', re.I),
    'el': re.compile(r'^[\u0370-\u03ff\u1f00-\u1fff]{2,}$'), 'grc': re.compile(r"^[\u0370-\u03ff\u1f00-\u1fff]{2,}$"),
}
latin = re.compile(r"^[^\W\d_]{2,}(-[^\W\d_]+)*$")


def corpus(lang):
    """依存関係のついた文から、語の頻度と、組の回数を数える。"""
    freq, kind = collections.Counter(), collections.defaultdict(collections.Counter)
    pairs, left, right, size = collections.Counter(), collections.Counter(), collections.Counter(), 0
    good = ok.get(lang, latin)
    for bank in BANKS[lang]:
        for path in sorted(glob.glob(f'{DATA}/ud/UD_{bank}*/*.conllu')):
            for block in open(path, encoding='utf8').read().split('\n\n'):
                rows = [r.split('\t') for r in block.split('\n') if r and r[0].isdigit()]
                rows = {r[0]: r for r in rows if len(r) > 7 and r[0].isdigit()}
                size += len(rows)
                word = {}
                for i, r in rows.items():
                    if r[3] in CONTENT and good.match(r[2]):
                        word[i] = lemma_of(r[2], r[3], lang)
                        freq[word[i]] += 1
                        kind[word[i]][r[3]] += 1
                for i, r in rows.items():
                    head = rows.get(r[6])
                    if i not in word or r[6] not in word:
                        continue
                    rel, a, b = r[7].split(':')[0], word[r[6]], word[i]
                    hp, dp = head[3], r[3]
                    name = (
                        'amod' if rel in ('amod', 'nmod', 'acl') and hp == 'NOUN' and dp == 'ADJ' else
                        'obj' if rel in ('obj', 'dobj', 'iobj') and hp == 'VERB' and dp == 'NOUN' else
                        'subj' if rel == 'nsubj' and hp == 'VERB' and dp == 'NOUN' and ':pass' not in r[7] else
                        'obl' if rel == 'obl' and hp == 'VERB' and dp == 'NOUN' else
                        'adv' if rel == 'advmod' and dp == 'ADV' and hp in ('VERB', 'ADJ') else
                        'noun' if rel in ('compound', 'nmod') and hp == dp == 'NOUN' else None)
                    if name and a != b:
                        pairs[name, a, b] += 1
                        left[name, a] += 1
                        right[name, b] += 1
    return freq, kind, pairs, left, right, size


def dictionary(lang):
    out = {}
    for path in sorted(glob.glob(f'{DICT}/lang-{lang}/words/*.jsonl')):
        for line in open(path, encoding='utf8'):
            try:
                e = json.loads(line)
            except ValueError:
                continue
            if e.get('headword'):
                out.setdefault(unicodedata.normalize('NFC', e['headword']), e)
    return out


def glosses(entry):
    """訳のうち、そのまま1語として引けるもの。「（感嘆）なんと」の括弧や、説明の長い訳は外す。"""
    out = []
    for line in entry.get('ja') or []:
        for g in re.split(r'[、,／/；;]', re.sub(r'[（(\[［].*?[）)\]］]|[〜～]', '', line)):
            if ok['ja'].match(g.strip()) and len(g.strip()) >= 2 or g.strip() in KANJI1:
                out.append(g.strip())
    return list(dict.fromkeys(out))


KANJI1 = set('月日星空海山川森雨雪風火水土金木花草石光影音色声夢心命神鬼竜龍王剣弓船橋道門家町村城国島湖波岸谷丘岩砂泥氷霧雲雷虹朝昼夜春夏秋冬人子父母兄弟姉妹友敵手足目耳口鼻頭首胸腹背腰腕指爪骨血肉皮毛犬猫馬牛羊豚鳥魚虫蛇熊狼虎象鹿')
os.makedirs(f'{OUT}/words', exist_ok=True)
entries_of = {lang: dictionary(lang) for lang in LANGS}
wanted_ja = collections.Counter(g for lang in LANGS if lang != 'ja' for e in entries_of[lang].values() for g in glosses(e))
info, lex, colls = {}, {}, {}
for lang in LANGS:
    freq, kind, pairs, left, right, size = corpus(lang)
    entries = entries_of[lang]
    low = 3 if size > 300_000 else 2
    words = [w for w, n in freq.most_common(TOP) if n >= low]
    seen = {w.lower() for w in words}
    words += [w for w in entries if w.lower() not in seen]
    if lang == 'ja':  # ほかの言語の訳に出る語も、点にする
        words += [w for w in wanted_ja if w not in set(words)]
    lex[lang] = {w: {'n': freq[w], 'pos': kind[w].most_common(1)[0][0] if freq[w] else ''} for w in words}
    best = collections.defaultdict(list)
    for (rel, a, b), n in pairs.items():
        if n >= low and a in lex[lang] and b in lex[lang]:
            score = 14 + math.log2(2 * n / (left[rel, a] + right[rel, b]))
            best[a].append((round(score, 1), n, rel, b, 0))
            best[b].append((round(score, 1), n, rel, a, 1))
    colls[lang] = {w: [[r, o, d, s, n] for s, n, r, o, d in sorted(v, key=lambda x: (-x[0], -x[1], x[3]))[:10]] for w, v in best.items()}
    info[lang] = {'banks': BANKS[lang], 'tokens': size, 'min': low, 'words': len(words)}
    print(lang, info[lang], 'collocations', len(colls[lang]), flush=True)

# 意味の近さ
known = {w: int(n) for w, n in (line.rstrip('\n').split('\t') for line in open(f'{DATA}/conceptnet/ja.tsv', encoding='utf8') if line.count('\t') == 1)}
key = {(lang, plain(w, lang)) for lang in LANGS for w in lex[lang]}
vec, ja_names, ja_rows = {}, [], []
with open(f'{DATA}/conceptnet/nb.txt', encoding='utf8') as f:
    next(f)
    for line in f:
        name, _, rest = line.partition(' ')
        _, _, lang, term = name.split('/', 3)
        wide = lang == 'ja' and known.get(term, 0) >= 25 and (ok['ja'].match(term) and len(term) >= 2 or term in KANJI1)
        if (lang, term) in key or wide:
            vec[lang, term] = np.array(rest.split(), dtype=np.float32)
        if wide:
            ja_names.append(term)
            ja_rows.append(vec[lang, term])
# 日本語は文の集まりが小さい。ほかの言語の2つ以上から、ごく近い語として引かれる語も点にする。
wide = np.stack(ja_rows)
wide /= np.linalg.norm(wide, axis=1, keepdims=True)
votes = collections.Counter()
for lang in LANGS:
    if lang == 'ja':
        continue
    own = [plain(w, lang) for w in lex[lang] if (lang, plain(w, lang)) in vec]
    m = np.stack([vec[lang, t] for t in own])
    m /= np.linalg.norm(m, axis=1, keepdims=True)
    found = set()
    for i in range(0, len(m), 500):
        sim = m[i:i + 500] @ wide.T
        top = np.argpartition(-sim, 2, axis=1)[:, :2]
        found |= {ja_names[k] for r, ks in enumerate(top) for k in ks if sim[r, k] >= 0.72}
    votes.update(found)
for w, n in votes.items():
    if n >= 2:
        lex['ja'].setdefault(w, {'n': 0, 'pos': ''})
info['ja']['words'] = len(lex['ja'])
names, mats = {}, {}
for lang in LANGS:
    names[lang] = [w for w in lex[lang] if (lang, plain(w, lang)) in vec]
    m = np.stack([vec[lang, plain(w, lang)] for w in names[lang]])
    mats[lang] = m / np.linalg.norm(m, axis=1, keepdims=True)
    info[lang]['vectors'] = len(names[lang])
near = {lang: collections.defaultdict(dict) for lang in LANGS}
for a in LANGS:
    for b in LANGS:
        sim = mats[a] @ mats[b].T
        k, least = (SAME + 3, SAME_MIN) if a == b else (CROSS, CROSS_MIN)
        if b == 'ja' != a:  # 日本語は、近さがほぼ同じなら、よく使う語を先にする
            sim = np.where(sim >= least, sim, -1)
            rank = sim + 0.03 * np.log1p([known.get(w, 0) for w in names[b]])
        else:
            rank = sim
        order = np.argpartition(-rank, k, axis=1)[:, :k]
        for i, w in enumerate(names[a]):
            found = [(float(sim[i, j]), names[b][j]) for j in sorted(order[i], key=lambda j: (-rank[i, j], names[b][j]))]
            found = [[o, round(100 * s)] for s, o in found if s >= least and not (a == b and plain(o, b) == plain(w, a))]
            if found:
                near[a][w][b] = found[: SAME if a == b else CROSS]

# 語源。親（もとの語）と、その親を同じくするほかの言語の語
nodes = collections.defaultdict(list)
for lang in LANGS:
    for w in lex[lang]:
        nodes[lang, plain(w, lang)].append(w)
up, down, kin = collections.defaultdict(set), collections.defaultdict(set), collections.defaultdict(set)
for line in open(f'{DATA}/conceptnet/etym.tsv', encoding='utf8'):
    _, rel, a, b, _ = line.split('\t', 4)
    a, b = a.split('/')[2:4], b.split('/')[2:4]
    a, b = tuple(a), tuple(b)
    if a == b:
        continue
    if rel.endswith('DerivedFrom'):
        up[a].add(b)
        down[b].add(a)
    else:
        kin[a].add(b)
        kin[b].add(a)


def show(k):
    return [k[0], nodes[k][0] if k in nodes else k[1].replace('_', ' ')]


rows = 0
for lang in LANGS:
    with open(f'{OUT}/words/{lang}.jsonl', 'w', encoding='utf8') as f:
        for w in sorted(lex[lang], key=lambda w: (-lex[lang][w]['n'], w)):
            k = (lang, plain(w, lang))
            row = {'w': w, 'n': lex[lang][w]['n'], 'pos': lex[lang][w]['pos']}
            entry = entries_of[lang].get(w)
            if entry and entry.get('audit') != 'doubtful':  # 辞典の見出し。訳、発音記号、確かめた語源
                row['ja'] = [g for g in entry.get('ja') or []][:3]
                row['ipa'] = entry.get('ipa') or ''
                if lang != 'ja':
                    row['to_ja'] = [g for g in glosses(entry) if g in lex['ja']][:4]
                if entry.get('reading'):
                    row['reading'] = entry['reading']
                if entry.get('etymology'):
                    row['etymology'] = entry['etymology']
                if entry.get('links'):
                    row['links'] = entry['links']
            if near[lang].get(w):
                row['near'] = near[lang][w]
            if colls[lang].get(w):
                row['with'] = colls[lang][w]
            parents = sorted(up[k])[:8]
            if parents:
                row['from'] = [show(p) for p in parents]
                sib = {s for p in parents for s in down[p] if s != k and s in nodes}
                if sib:
                    row['kin'] = [show(s) for s in sorted(sib)[:12]]
            into = sorted(d for d in down[k] if d in nodes)[:12]
            if into:
                row['into'] = [show(d) for d in into]
            related = sorted(d for d in kin[k] if d in nodes and d[0] != lang)[:8]
            if related:
                row['related'] = [show(d) for d in related]
            f.write(json.dumps(row, ensure_ascii=False, separators=(',', ':')) + '\n')
            rows += 1
json.dump(info, open(f'{OUT}/words/about.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print('rows', rows)
