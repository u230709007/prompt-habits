// Joins a prompt written in Turkish with the same prompt written in English, using only the
// word list below. When anything is unclear the prompts stay apart: a missed match is
// harmless, but a wrong one would suggest the wrong prompt.
//
// To teach it a word, add a line. English: every form, except a plural -s.
// Turkish verbs: the bare command form. Turkish nouns: the stem, plus the changed stem
// where the last consonant softens (sonuç, sonuc-u).

/** @type {Array<[id: string, english: string[], turkish: string[]]>} */
const VERBS = [
  ['add', ['add'], ['ekle']],
  ['build', ['build'], ['derle', 'build et', 'build al']],
  ['check', ['check'], ['kontrol et']],
  ['clean', ['clean', 'clean up'], ['temizle']],
  ['close', ['close'], ['kapat']],
  ['commit', ['commit'], ['commit et', 'commit at', 'commit yap', 'commitle']],
  ['compare', ['compare'], ['karşılaştır']],
  ['continue', ['continue'], ['devam et']],
  ['convert', ['convert'], ['dönüştür']],
  ['copy', ['copy'], ['kopyala']],
  ['create', ['create'], ['oluştur']],
  ['delete', ['delete'], ['sil']],
  ['deploy', ['deploy'], ['deploy et', 'deployla']],
  ['explain', ['explain'], ['açıkla', 'anlat']],
  ['find', ['find'], ['bul']],
  ['fix', ['fix'], ['düzelt', 'fixle']],
  ['format', ['format'], ['formatla', 'biçimlendir']],
  ['improve', ['improve'], ['iyileştir']],
  ['install', ['install'], ['kur', 'yükle']],
  ['list', ['list'], ['listele']],
  ['merge', ['merge'], ['birleştir', 'merge et', 'mergele']],
  ['modify', ['change', 'modify'], ['değiştir']],
  ['move', ['move'], ['taşı']],
  ['open', ['open'], ['aç']],
  ['optimize', ['optimize', 'optimise'], ['optimize et']],
  ['push', ['push'], ['push et', 'push yap', 'pushla']],
  ['refactor', ['refactor'], ['refactor et', 'refactor yap']],
  ['remove', ['remove'], ['kaldır']],
  ['review', ['review'], ['incele', 'review et', 'review yap']],
  ['run', ['run'], ['çalıştır']],
  ['save', ['save'], ['kaydet']],
  ['shorten', ['shorten'], ['kısalt']],
  ['show', ['show'], ['göster']],
  ['simplify', ['simplify'], ['basitleştir', 'sadeleştir']],
  ['start', ['start'], ['başlat']],
  ['stop', ['stop'], ['durdur']],
  ['summarize', ['summarize', 'summarise'], ['özetle', 'özet çıkar']],
  ['test', ['test'], ['test et', 'test yap']],
  ['translate', ['translate'], ['çevir', 'tercüme et']],
  ['update', ['update'], ['güncelle']],
  ['write', ['write'], ['yaz']],
];

const NOUNS = [
  ['answer', ['answer'], ['cevap', 'cevab', 'yanıt']],
  ['branch', ['branch', 'branches'], ['branch', 'dal']],
  ['button', ['button'], ['buton']],
  ['changes', ['changes'], ['değişiklik', 'değişikliğ']],
  ['class', ['class', 'classes'], ['sınıf']],
  ['code', ['code'], ['kod']],
  ['comment', ['comment'], ['yorum']],
  ['commit', ['commit'], ['commit']],
  ['component', ['component'], ['bileşen']],
  ['database', ['database'], ['veritabanı']],
  ['documentation', ['documentation', 'docs'], ['dokümantasyon']],
  ['email', ['email', 'mail'], ['mail', 'eposta']],
  ['english', ['english'], ['ingilizce']],
  ['error', ['error', 'bug'], ['hata']],
  ['example', ['example'], ['örnek', 'örneğ']],
  ['feature', ['feature'], ['özellik', 'özelliğ']],
  ['file', ['file'], ['dosya']],
  ['folder', ['folder'], ['klasör']],
  ['function', ['function'], ['fonksiyon']],
  ['image', ['image'], ['resim', 'resm']],
  ['line', ['line'], ['satır']],
  ['menu', ['menu'], ['menü']],
  ['message', ['message'], ['mesaj']],
  ['package', ['package'], ['paket']],
  ['page', ['page'], ['sayfa']],
  ['pr', ['pr', 'pull request'], ['pr']],
  ['project', ['project'], ['proje']],
  ['question', ['question'], ['soru']],
  ['report', ['report'], ['rapor']],
  ['result', ['result'], ['sonuç', 'sonuc']],
  ['sentence', ['sentence'], ['cümle']],
  ['server', ['server'], ['sunucu']],
  ['table', ['table'], ['tablo']],
  ['test', ['test'], ['test']],
  ['text', ['text'], ['metin', 'metn']],
  ['title', ['title'], ['başlık', 'başlığ']],
  ['turkish', ['turkish'], ['türkçe']],
  ['variable', ['variable'], ['değişken']],
  ['window', ['window'], ['pencere']],
];

// Words that take no endings.
const OTHERS = [
  ['again', ['again'], ['tekrar', 'yeniden']],
  ['all', ['all'], ['tüm', 'bütün']],
  ['and', ['and'], ['ve']],
  ['briefly', ['briefly'], ['kısaca']],
  ['every', ['every'], ['her']],
  ['first', ['first'], ['ilk']],
  ['last', ['last'], ['son']],
  ['new', ['new'], ['yeni']],
  ['old', ['old'], ['eski']],
  ['only', ['only'], ['sadece', 'yalnızca']],
  ['step-by-step', ['step by step'], ['adım adım']],
  ['this', ['this', 'it'], ['bu', 'bunu']],
];

const DROPPED = new Set(['me', 'bana']);
// Where English puts a word before the noun, Turkish uses an ending or a word after it.
const BEFORE = { to: 'to', into: 'to', from: 'from', in: 'in', for: 'for', with: 'with' };
const AFTER = { için: 'for', ile: 'with', olarak: 'in' };
const POLITE = new Set(['mısın', 'misin', 'musun', 'müsün']);
const MAX_PHRASE = 3;

const PLACEHOLDER = /^\{\w+\}$/;

/** The vowels that endings take after this stem. */
function harmony(stem) {
  const last = stem.match(/[aeıioöuü](?=[^aeıioöuü]*$)/)?.[0] ?? 'e';
  return { a: 'aıou'.includes(last) ? 'a' : 'e', i: { a: 'ı', ı: 'ı', o: 'u', u: 'u', ö: 'ü', ü: 'ü' }[last] ?? 'i' };
}

/** Every form of a noun this list understands, with the role its ending gives it. */
function* nounForms(stem) {
  // Endings on an abbreviation need an apostrophe (PR'ı), which is handled with names.
  if (!/[aeıioöuü]/.test(stem)) {
    yield [stem, ''];
    return;
  }
  const softened = /[bcğ]$|metn$|resm$/.test(stem);
  const { a } = harmony(stem);
  const plural = `${stem}l${a}r`;
  if (!softened) yield [stem, ''];
  for (const base of softened ? [stem] : [stem, plural]) {
    const { a: A, i: I } = harmony(base);
    const vowel = /[aeıioöuü]$/.test(base);
    const d = /[çfhkpsşt]$/.test(base) ? 't' : 'd';
    if (base === plural) yield [base, ''];
    yield [`${base}${vowel ? 'y' : ''}${I}`, ''];
    yield [`${base}${vowel ? 'y' : ''}${A}`, 'to'];
    if (!softened) {
      yield [`${base}${d}${A}`, 'in'];
      yield [`${base}${d}${A}ki`, 'in'];
      yield [`${base}${d}${A}n`, 'from'];
    }
    // With a possessive: commit mesajı, commit mesajını, commit mesajına
    const own = `${base}${vowel ? 's' : ''}${I}`;
    yield [own, ''];
    yield [`${own}n${I}`, ''];
    yield [`${own}n${A}`, 'to'];
    yield [`${own}nd${A}`, 'in'];
    yield [`${own}nd${A}ki`, 'in'];
    yield [`${own}nd${A}n`, 'from'];
  }
}

/** The question forms of a verb: "yazar mısın", "yazabilir misin". */
function* politeForms(command) {
  const at = command.lastIndexOf(' ') + 1;
  const stem = command.slice(at).replace(/^et$/, 'ed');
  const vowel = /[aeıioöuü]$/.test(stem);
  const { a } = harmony(stem);
  const before = command.slice(0, at);
  for (const v of vowel ? [''] : [a, ...'ıiuü']) yield `${before}${stem}${v}r`;
  yield `${before}${stem}${vowel ? 'y' : ''}${a}bilir`;
}

/** @type {Map<string, { id: string, kind: 'verb' | 'noun' | 'other', role?: string, polite?: boolean }>} */
const LEXICON = new Map();
const learn = (phrase, meaning) => LEXICON.has(phrase) || LEXICON.set(phrase, meaning);
for (const [id, english, turkish] of OTHERS) {
  for (const word of [...english, ...turkish]) learn(word, { id, kind: 'other' });
}
for (const [id, english, turkish] of VERBS) {
  for (const word of [...english, ...turkish]) learn(word, { id, kind: 'verb' });
  for (const command of turkish) {
    for (const form of politeForms(command)) learn(form, { id, kind: 'verb', polite: true });
  }
}
for (const [id, english, turkish] of NOUNS) {
  for (const word of english) {
    learn(word, { id, kind: 'noun', role: '' });
    learn(`${word}s`, { id, kind: 'noun', role: '' });
  }
  for (const stem of turkish) {
    for (const [form, role] of nounForms(stem)) learn(form, { id, kind: 'noun', role });
  }
}

// "test" and "commit" are both a verb and a noun.
const NOUN_IDS = new Set(NOUNS.map(([id]) => id));

/** The role in an ending written after an apostrophe: README'yi, README'ye */
function roleOf(ending) {
  if (/^[yns]?[ıiuü](?:n[ıiuü])?$/.test(ending)) return '';
  if (/^[yn]?[ae]$/.test(ending)) return 'to';
  if (/^n?[dt][ae]$/.test(ending)) return 'in';
  if (/^n?[dt][ae]n$/.test(ending)) return 'from';
  return undefined;
}

/**
 * Describes what a prompt asks for, the same way for both languages.
 * @param {string} template A lower-case template
 * @param {Set<string>} filler Words to ignore
 * @param {(word: string) => string | undefined} [stem] Plural forms outside the dictionary
 * @returns {string | undefined} Nothing when the prompt isn't understood well enough
 */
export function meaningOf(template, filler, stem) {
  const words = template.match(/\{+\w+\}+|[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)?|['’][\p{L}\p{M}]+/gu) ?? [];
  const parts = [];
  let role = '';
  let unknown = 0;
  let known = 0;
  // Only a noun can take the role of a word such as "to".
  const addNoun = (id, ownRole) => {
    if (role && ownRole) return false;
    parts.push({ id, role: role || ownRole, noun: true });
    role = '';
    return true;
  };

  for (let index = 0; index < words.length; ) {
    let meaning;
    let length = Math.min(MAX_PHRASE, words.length - index);
    for (; length > 0; length -= 1) {
      meaning = LEXICON.get(words.slice(index, index + length).join(' '));
      if (meaning) break;
    }
    if (meaning) {
      index += length;
      if (meaning.polite) {
        if (!POLITE.has(words[index])) return undefined;
        index += 1;
      }
      known += 1;
      if (meaning.kind === 'noun') {
        if (!addNoun(meaning.id, meaning.role)) return undefined;
      } else {
        if (role && meaning.kind === 'verb' && !NOUN_IDS.has(meaning.id)) return undefined;
        if (role && NOUN_IDS.has(meaning.id)) addNoun(meaning.id, '');
        else parts.push({ id: meaning.id, role: '', noun: NOUN_IDS.has(meaning.id) });
      }
      continue;
    }

    const word = words[index];
    index += 1;
    if (filler.has(word) || DROPPED.has(word)) continue;
    if (Object.hasOwn(BEFORE, word)) {
      if (role) return undefined;
      role = BEFORE[word];
      continue;
    }
    if (Object.hasOwn(AFTER, word)) {
      const previous = parts.at(-1);
      if (!previous?.noun || previous.role) return undefined;
      previous.role = AFTER[word];
      continue;
    }

    let [name, ending] = word.split(/['’]/);
    if (PLACEHOLDER.test(word) && /^['’]/.test(words[index] ?? '')) {
      ending = words[index].slice(1);
      index += 1;
    }
    const ownRole = ending === undefined ? '' : roleOf(ending);
    if (!name || ownRole === undefined) return undefined;
    // PR'ı, Türkçe'ye
    const noun = LEXICON.get(name);
    if (noun && NOUN_IDS.has(noun.id)) known += 1;
    // A name or a placeholder means the same in both languages.
    else unknown += 1;
    const id = noun && NOUN_IDS.has(noun.id) ? noun.id : stem?.(name) ?? name;
    if (!addNoun(id, ownRole)) return undefined;
  }

  // Word order differs between the languages, so it can't tell two unknown words apart:
  // "python to go" and "go to python" would look the same.
  if (role || unknown > 1 || known === 0 || parts.length < 2) return undefined;
  // The order of steps matters: "test and deploy" isn't "deploy and test".
  const steps = [[]];
  for (const part of parts) {
    if (part.id === 'and') steps.push([]);
    else steps.at(-1).push(part.role ? `${part.id}@${part.role}` : part.id);
  }
  return `~ ${steps.map((step) => step.sort().join(' ')).join(' & ')}`;
}
