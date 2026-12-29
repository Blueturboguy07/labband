// The generator of presets and AutoMix read English words. These lists give them the same words from Spanish and Portuguese.
import { lang } from './index'

/** Each row: words without accents, and the English word. The order counts. */
export type Heard = [RegExp, string][]
/** `any`: also when the app is in English. */
export function english(text: string, list: Heard, any = false) {
  const s = text.toLowerCase().replace(/’/g, "'")
  if (lang() === 'en' && !any) return s
  // In Portuguese "mas" is "but" and "no" is "in the". In Spanish "más" is "more".
  const own = lang() === 'pt' ? s.replace(/ mas /g, ' but ').replace(/(^| )no /g, '$1') : s
  return list.reduce((x, [from, to]) => x.replace(from, to), own.normalize('NFD').replace(/[\u0300-\u036f]/g, ''))
}

export const MIX: Heard = [
  [/\bno tan(?:to)?\b|\bnao tao\b|\bnao tanto\b/g, 'not so'], [/\bnao\b/g, 'not'], [/\b(?:sin|sem)\b/g, 'without'], [/\becos?\b/g, 'echo'], [/\be[fl]e[ci]?tos?\b/g, 'effects'], [/\bvelocidade?\b/g, 'speed'], [/\blimpi[oa]s?\b|\blimp[oa]s?\b/g, 'clean'],
  [/\b(?:demasiado|muy|muito) (?:fuerte|forte|alt[oa])s?\b|\b(?:fuerte|forte|alt[oa])s? demais\b/g, 'too loud'], [/\b(?:demasiado|muy|muito) (?:baj[oa]|baix[oa]|suave)s?\b|\bbaix[oa]s? demais\b/g, 'too quiet'],
  [/\b(?:demasiado|demais)\b/g, 'too'], [/(\w.*)\b(?:mas|mais) (?:baj|baix)[oa]s?\b/g, '$1 quieter'], [/\b(?:un|um) (?:poc|pouc|poquit|pouquinh)o\b|\b(?:ligera|leve)mente\b/g, 'slightly'], [/\bmuch[oa]\b|\bmuit[oa]\b|\bbastante\b/g, 'much'],
  [/\b(?:voz|voces|vozes|vocal|vocales|vocais|canto|coros?)\b/g, 'vocals'], [/\b(?:bateria|tambores|bombo|bumbo|caja|caixa|tarola|redoblante|platillos?|pratos?|percusion|percussao)\b/g, 'drums'], [/\b(?:bajos?|baixos?|graves?)\b/g, 'bass'],
  [/\b(?:guitarras?|violao|violoes|teclados?|teclas|sintes?|sintetizador(?:es)?|cuerdas|cordas|melodias?|acordes?|instrumentos?|musica)\b/g, 'music'],
  [/\b(?:sub(?:e|a|ir|ele)|aument(?:a|e|ar)|realz\w+|realc\w+|resalt\w+|destac\w+|destaque|mas|mais|fuerte|forte|alt[oa]|adelante|frente)\b/g, 'louder'],
  [/\b(?:baj(?:a|e|ar|ale)|a?baix(?:a|e|ar)|reduc\w+|reduz\w*|disminuy\w+|diminu\w+)\b/g, 'lower'], [/\bmenos\b/g, 'less'],
  [/\b(?:ampli[oa]|abiert[oa]|abert[oa]|anch[oa]|estereo)\b/g, 'wide'], [/\b(?:estrech[oa]|estreit[oa]|cerrad[oa]|fechad[oa])\b/g, 'narrow'], [/\b(?:brill\w+|brilh\w+|clar[oa]|claridad|clareza|agudos?)\b/g, 'bright'],
  [/\b(?:oscur[oa]|escur[oa]|calid[oa]|quente)\b/g, 'warm'], [/\b(?:cargad[oa]|carregad[oa]|embarrad[oa]|embolad[oa]|espacio|espaco)\b/g, 'crowded'], [/\b(?:suav\w+|tranquil[oa]|calm[oa])\b/g, 'soften'], [/\b(?:pegada|energia|fuerza|peso)\b/g, 'punch'],
  [/\b(?:equilibrad[oa]|balancead[oa]|parej[oa]|igual|nivelad[oa])\b/g, 'balanced'], [/ [ye] /g, ' and '], [/ pero | porem /g, ' but '],
]

export const SOUND: Heard = [
  [/\b(?:voz|voces|vozes) graves?\b/g, 'deep voice'], [/\b(?:voz|voces|vozes) agudas?\b/g, 'high voice'], [/\b(?:voz|voces|vozes|vocales|vocais)\b/g, 'vocals'],
  [/\b(?:sin|sem)\b/g, 'without'], [/\b(?:quit(?:a|ar|e)|elimin(?:a|ar|e)|sac(?:a|ar)|tir(?:a|ar|e)|remov[ae]r?)\b/g, 'remove'], [/\b(?:menos|baj(?:a|ar|e)|baix(?:a|ar|e)|reduc\w+|reduz\w*)\b/g, 'less'], [/\bno tan(?:to)?\b|\bnao tao\b|\bnao tanto\b/g, 'not so'], [/\bnao\b/g, 'not'],
  [/\b(without|remove|less|not so) (?:el|la|los|las|os?|as?|del?|d[oa]s?)\b/g, '$1'],
  [/\bruidos?\b/g, 'noise'], [/\breverber\w+/g, 'reverb'], [/\bcompres\w+/g, 'compress'], [/\bprof[ei]ss?ional\w*/g, 'release'], [/\bagudos\b/g, 'bright'], [/\blimpi[oa]s?\b|\blimp[oa]s?\b/g, 'clean'], [/\b(?:nitid|cristalin|definid)[oa]s?\b/g, 'crisp'], [/\bclar[oa]s?\b|\bclaridad\b|\bclareza\b/g, 'clear'], [/\bbrill\w+|\bbrilh\w+/g, 'bright'], [/\bmodern[oa]s?\b/g, 'modern'],
  [/\bcalid[oa]s?\b|\bquentes?\b|\bcalidez\b/g, 'warm'], [/\bsuav\w+/g, 'soft'], [/\b(?:oscur|escur)[oa]s?\b/g, 'dark'], [/\b(?:profund[oa]|grave)s?\b/g, 'deep'], [/\b(?:telefono|telefone|celular)\b/g, 'phone'], [/\b(?:pequen|chic)[oa]s?\b/g, 'small'],
  [/\b(?:viej|antigu|antig|velh)[oa]s?\b/g, 'old'], [/\b(?:bajo|baixo)s?\b/g, 'bass'], [/\bpesad[oa]s?\b/g, 'heavy'], [/\b(?:equilibrad|balancead)[oa]s?\b/g, 'balanced'], [/\b(?:pegada|golpe|impacto)\b/g, 'punch'], [/\b(?:fuerte|forte|alt[oa]|potente)s?\b/g, 'loud'],
  [/\b(?:cerca|cercan[oa]|perto|proxim[oa])s?\b/g, 'close'], [/\bintim[oa]s?\b/g, 'intimate'], [/\bsuss?urr\w+/g, 'whisper'], [/\b(?:octava|oitava)s?\b/g, 'octave'], [/\brobo\b/g, 'robot'], [/\bmonstr\w+/g, 'monster'], [/\bdemoni\w+/g, 'demon'], [/\b(?:coros?|coral)\b/g, 'choir'],
  [/\bh?armonias?\b/g, 'harmony'], [/\b(?:videojuego|jogo)s?\b/g, 'game'], [/\b(?:cinta|fita)\b/g, 'tape'], [/\b(?:gastad|gast)[oa]s?\b/g, 'worn'], [/\bdistor\w+/g, 'distorted'], [/\b(?:suci|suj)[oa]s?\b/g, 'dirty'], [/\bagress?iv[oa]s?\b/g, 'aggressive'],
  [/\b(?:guitarra|violao|violoe)s?\b/g, 'guitar'], [/\bbateria\b/g, 'drums'], [/\b(?:ampli|anch|abiert|abert)[oa]s?\b/g, 'wide'], [/\b(?:doble|duplicad[oa]|dobrad[oa])s?\b/g, 'double'], [/\bgrandes?\b/g, 'big'], [/\b(?:sueno|sonho|sonador|sonhador|onirico)\w*/g, 'dreamy'],
  [/\becos?\b/g, 'echo'], [/\brepetic\w+/g, 'repeat'], [/\b(?:espacio|espaco|espacial)\b/g, 'space'], [/\bambientes?\b/g, 'ambient'], [/\b(?:iglesia|igreja)\b/g, 'church'], [/\bcatedral\b/g, 'cathedral'], [/\b(?:enorme|gigante|inmens[oa]|imens[oa])s?\b/g, 'huge'], [/\betere[oa]s?\b/g, 'ethereal'],
  [/\b(?:espacios|espacos)[oa]s?\b/g, 'spacious'], [/\batmosferic[oa]s?\b/g, 'atmospheric'], [/\bprofundidade?\b/g, 'depth'], [/\b(?:aire|ar)\b/g, 'air'], [/\badelante\b|\b(?:al|na) frente\b/g, 'upfront'], [/\bpresen[cs]\w+/g, 'presence'], [/\bvolume[n]?\b/g, 'loudness'],
  [/\b(?:list|pront)[oa]s? para (?:publicar|lancar)\b/g, 'release'], [/\b(?:sala|cuarto|quarto|habitacion)\b/g, 'room'], [/\b(?:en|ao) vivo\b/g, 'live'], [/\bmojad[oa]s?\b|\bmolhad[oa]s?\b/g, 'wet'], [/\bsec[oa]s?\b/g, 'dry'], [/\b(?:real|natural)(?:es|mente)?\b|\bnaturais\b/g, 'natural'],
  [/\b(?:mas|mais|quiero|quero|que|una?s?|uma?s?|uns|el|la|los|las|lo|os?|as?|del?|d[oa]s?|con|com|para|por|mis?|minhas?|meus?|como|sue[nr]\w+|soe|soar|sonidos?|som|sons|sea|seja|y|e|muy|muito|mucho|un|em?|en|nas?|haz|faca|fazer|deja|deixe|toque|dale|agreg\w+|anad\w+|pon(?:er|ga|gas|le|lo)?|adicion\w+|colo(?:ca|que)\w*)\b/g, ''], [/\s+/g, ' '],
]
