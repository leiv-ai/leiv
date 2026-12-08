/*
 * Tegn som ikke synes, eller som snur eller skjuler tekst: merket som ⟨U+202E⟩ der Leiv viser tekst fra filer, kommandoer
 * og nettsider (godkjenningskort, arbeidsloggen, filkort, Filer-panelet og faner). Ren TS uten React og DOM.
 */

/**
 * Tegn som ikke synes, eller som snur eller skjuler tekst i nettleseren. Hele klassene merkes, ikke enkelttegn:
 * styretegn (\p{Cc}, unntatt tabulator og linjeskift), formattegn (\p{Cf}, som styretegn for skriveretning og tegn uten
 * bredde), tegn som vanligvis ikke vises (\p{Default_Ignorable_Code_Point}, som variasjonsvelgere, Hangul-fyll og
 * tag-tegn), alle mellomrom utenom vanlig mellomrom (\p{Zs}, \p{Zl} og \p{Zp}) og noen blanke tegn (U+2800, U+16FE4 og
 * U+1D159). Skallet leser dem som vanlige tegn, så de vises som ⟨U+202E⟩ (⟨CR⟩ for \r) i kortet og i «Vis».
 * Variasjonsvelgerne U+FE0E og U+FE0F rett etter en emoji (eller i en talltast som 1️⃣) og U+200D mellom to emojier
 * (som i 👨‍💻 og ❤️‍🔥) hører til emojiene og står umerket. Kodepunkter uten tildeling (\p{Cn}) regnes ikke som emojier.
 * Den samme listen gjelder kommandokortet, filkortet og nettleserkortene.
 */
export const USYNLIG =
  /(?![\t\n \u200d\ufe0e\ufe0f])[\p{Cc}\p{Cf}\p{Zs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800\u{16fe4}\u{1d159}]|(?<![^\P{Extended_Pictographic}\p{Cn}]|[0-9#*])[\ufe0e\ufe0f]|(?<=[0-9#*])[\ufe0e\ufe0f](?!\u20e3)|(?<![^\P{Extended_Pictographic}\p{Cn}][\ufe0f\p{Emoji_Modifier}]?)\u200d|\u200d(?![^\P{Extended_Pictographic}\p{Cn}])/gu;

/**
 * Tegn utenfor ASCII som kan ligne på tegnene skallet bruker (\ ' " ` # ; | & $ ( ) < > ~ * ? [ ] { } / = og flere), men
 * som skallet leser som vanlige bokstaver: alle tegn utenfor ASCII i \p{P} (tegnsetting), \p{S} (symboler) og \p{Lm}
 * (som ʼ og ˋ), noen bokstaver og sifre som ser ut som slike tegn (som ꞌ U+A78C og ǀ U+01C0), streker som legges over et
 * tegn (som U+0338), og kombinerende tegn uten en bokstav eller et siffer foran. Listen over bokstaver og sifre har også
 * alle tegn utenfor ASCII som Unicode-listen over tegn som kan forveksles (confusables.txt, versjon 18.0.0), knytter til
 * ett eller flere av tegnene ' " \ * / ( ) < > = & $ ? og ! (se THIRD_PARTY_NOTICES.md), som ᑊ U+144A, ᛌ U+16CC og
 * י U+05D9 for ', ײ U+05F2 for ", 丶 U+4E36 for \ og ノ U+30CE for /. De merkes også i tekst på hebraisk og japansk.
 * Fargede emojier står umerket. Med «∖» (U+2216) ser `echo ∖; rm -rf ola` ut som en ufarlig `echo \;`, og med ᑊ ser
 * `echo ᑊ; rm -rf ola ᑊ` ut som `echo '; rm -rf ola '`, men skallet sletter mappen «ola» i begge. Bare kommandoer merkes
 * (`synligeTegn` med `forveksling`): kortet, «Vis» og advarselen for «Tillat alltid» setter en stiplet ramme rundt
 * tegnene, og Kontekst-panelet viser dem som ⟨U+2216⟩. Det samme uttrykket som `FORVEKSLINGSTEGN` i src/agent/verktoy.ts.
 */
export const FORVEKSLING =
  /(?![\x00-\x7f\p{Emoji_Presentation}\p{Emoji_Modifier}])(?!\p{Extended_Pictographic}\ufe0f)[\p{P}\p{S}\p{Lm}\u01c0\u01c3\u0241\u0242\u0294\u04c0\u04cf\u0660\u06f0\u141f\u1433\u1438\u16c1\u2d4f\ua4f2\ua78b\ua78c\u0334-\u0338\u20d2\u20d3\u20e5\u20eb\u0586\u05d9\u05f2\u097d\u13ae\u144a\u156f\u16b2\u16cc\u2cc6\u2cc7\u2d51\u2d66\u2e62\u2e63\u30ce\u4e36\u4e3f\ua6eb\ua778\uff89\u{10140}\u{10141}\u{1031f}\u{1032d}\u{11053}\u{16aec}\u{16f3f}]|(?<![\p{L}\p{N}\p{M}])(?![\ufe00-\ufe0f\u{e0100}-\u{e01ef}])\p{M}/gu;

/** Om teksten har tegn som kan forveksles med tegn skallet bruker (se `FORVEKSLING`). */
export const harForvekslingstegn = (tekst: string): boolean => new RegExp(FORVEKSLING.source, "u").test(tekst);

/**
 * Bokstaver som kan ligne på vanlige latinske bokstaver, men er andre tegn: noen greske (α ο ν ι κ ρ τ υ χ og store Α Β Ε
 * Ζ Η Ι Κ Μ Ν Ο Ρ Τ Υ Χ), alle kyrilliske og armenske bokstaver (også Ь, Ԁ, ԍ, г, п og ѡ, som ligner på b, d, G, r, n og
 * w), alle bokstavene i cherokee, koptisk, lisu og noen andre alfabeter med bokstaver som er formet som latinske, latinske
 * bokstaver utenfor de vanlige europeiske (gruppe 1 i `SKRIFT`, som ɡ U+0261, ᴏ U+1D0F og ｇ U+FF47) og bokstaver fra
 * matematiske alfabeter (𝗀, ℊ). I tillegg alt i `MOTPART`. Greske bokstaver som ikke ligner på latinske, som μ, Ω, Δ, π
 * og λ i «10kΩ», «50 μg» og «Δt», er ikke med, heller ikke ohm-tegnet Ω (U+2126) og ℧ (U+2127). De samme uttrykkene som
 * `LIGNER`, `MOTPART`, `SKALLORD` og `SKRIFT` i src/agent/verktoy.ts.
 */
export const LIGNER =
  /[\u037f\u0391\u0392\u0395-\u0397\u0399\u039a\u039c\u039d\u039f\u03a1\u03a4\u03a5\u03a7\u03b1\u03b9\u03ba\u03bd\u03bf\u03c1\u03c4\u03c5\u03c7\u03f2\u03f3\u03f9]|(?=\p{L})[\p{Script=Cyrillic}\p{Script=Armenian}]|[\p{Script=Cherokee}\p{Script=Coptic}\p{Script=Lisu}\p{Script=Canadian_Aboriginal}\p{Script=Runic}\p{Script=Old_Italic}\p{Script=Tifinagh}\p{Script=Osage}]|(?![A-Za-z\u00aa\u00ba\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u0130\u0132-\u0137\u0139-\u017e\u018f\u01a0\u01a1\u01af\u01b0\u01b7\u01cd-\u01f0\u01f4-\u01ff\u0218-\u021b\u0259\u0292\u1e00-\u1eff])\p{Script=Latin}|(?=\p{L})(?![\u2126\u2127])[\u2100-\u214f\u{1d400}-\u{1d7ff}]/u;
/**
 * Bokstaver og sifre utenfor ASCII som Unicode-listen over tegn som kan forveksles (confusables.txt, versjon 18.0.0)
 * knytter til én vanlig latinsk bokstav eller ett siffer (A–Z, a–z og 0–9), og alle bokstaver og sifre i de matematiske
 * alfabetene (𝗀, 𝟢). For eksempel gresk σ og γ (o og y), kyrillisk ѕ, с, о, р, е og һ, hebraisk ס, arabisk ا og ه,
 * georgisk ყ, sifre som bengalsk ০, malayalam ൦, gujarati ૦ og arabisk-indisk ٥ (o), og fullbredde-sifre som １ (l). Se
 * THIRD_PARTY_NOTICES.md. Leiv har tatt med kodepunktene, ikke selve filen.
 */
export const MOTPART =
  /[\u00fe\u0131\u017f\u0184\u018d\u0192\u0196\u01a6\u01a7\u01b7\u01bc\u01bd\u01bf\u01c0\u021c\u0222\u0223\u0237\u024c\u0251\u0261\u0263\u0269\u026a\u026f\u0284\u028b\u028f\u037f\u0391\u0392\u0395-\u0397\u0399\u039a\u039c\u039d\u039f\u03a1\u03a4\u03a5\u03a7\u03b1\u03b3\u03b9\u03bd\u03bf\u03c1\u03c3\u03c5\u03d2\u03dc\u03e8\u03ec\u03ed\u03f1-\u03f3\u03f8-\u03fa\u0405\u0406\u0408\u0410\u0412\u0415\u0417\u041a\u041c-\u041e\u0420-\u0423\u0425\u042c\u0430\u0431\u0433\u0435\u043e\u0440\u0441\u0443\u0445\u0448\u0455\u0456\u0458\u0461\u0474\u0475\u04ae\u04af\u04ba\u04bb\u04bd\u04c0\u04cf\u04e0\u0501\u050c\u051a-\u051d\u0545\u054d\u054f\u0555\u0561\u0563\u0566\u0570\u0575\u0578\u057c\u057d\u0581\u0582\u0584\u0585\u05d5\u05d8\u05df\u05e1\u0627\u0647\u0661\u0665\u0667\u06be\u06c1\u06d5\u06f1\u06f5\u06f7\u07c0\u07ca-\u07cc\u07d3\u07d5\u07e0\u0840\u0966\u0969\u09e6\u09ea\u09ed\u0a66\u0a67\u0a6a\u0ae6\u0ae9\u0b20\u0b66\u0b68\u0be6\u0c66\u0ce6\u0d1f\u0d20\u0d66\u0d6d\u0e50\u0ed0\u1004\u101d\u1040\u105a\u10b9\u10bd\u10c7\u10cd\u10e7\u10fd\u10ff\u110b\u11bc\u1200\u12d0\u13a0-\u13a2\u13a5\u13a9-\u13ac\u13b3\u13b7\u13bb\u13bd\u13c0\u13c2\u13c3\u13ce\u13cf\u13d2\u13d4\u13d5\u13d9\u13da\u13de\u13df\u13e2\u13e6\u13e7\u13ee\u13f3\u13f4\u142f\u144c\u146d\u146f\u1472\u148d\u14aa\u14bf\u1541\u157c\u157d\u1587\u15af\u15b4\u15c5\u15de\u15ea\u15f0\u15f7\u1616\u16b7\u16c1\u16d0\u16d5\u16d6\u1702\u172a\u1763\u17e0\u1a45\u1a80\u1a90\u1c82-\u1c84\u1c95\u1cb7\u1cbd\u1cbf\u1cf5\u1d04\u1d0f\u1d11\u1d1c\u1d20-\u1d22\u1d26\u1d83\u1d8c\u1e9d\u1eff\u2102\u210a-\u210e\u2110-\u2113\u2115\u2119-\u211d\u2124\u2128\u212c\u212d\u212f-\u2131\u2133\u2134\u2139\u213d\u2145-\u2149\u2160\u2164\u2169\u216c-\u2170\u2174\u2179\u217c-\u217e\u2c6b\u2c6c\u2c82\u2c85\u2c8c-\u2c8e\u2c92-\u2c94\u2c98\u2c9a\u2c9c\u2c9e\u2c9f\u2ca2-\u2ca6\u2ca8\u2ca9\u2cac\u2cbd\u2cc4\u2cca-\u2ccc\u2cce-\u2cd0\u2cd2\u2cd3\u2cdc\u2d2d\u2d38\u2d39\u2d4a\u2d4f\u2d54\u2d55\u2d5d\u3007\u3112\u311a\u3147\u4e05\u4e2b\ua4d0-\ua4d4\ua4d6\ua4d7\ua4d9\ua4da\ua4dc\ua4dd\ua4df-\ua4e3\ua4e6\ua4e7\ua4ea-\ua4ec\ua4ee\ua4f0\ua4f2-\ua4f4\ua50b\ua543\ua557\ua56f\ua576\ua589\ua5cb\ua644\ua647\ua6c9\ua6df\ua6ef\ua731\ua75a\ua76a\ua76e\ua76f\ua781\ua798\ua799\ua79f\ua7ab\ua7ae\ua7b2-\ua7b4\ua7fa\ua7fe\ua830\uab32\uab35\uab3d\uab47\uab48\uab4e\uab52\uab5a\uab64\uab75\uab81\uab83\uab93\uab9e\uaba4\uaba9\uabaa\uabaf\uabbe\ufba6-\ufbad\ufe8d\ufe8e\ufee9-\ufeec\uff10-\uff19\uff21-\uff3a\uff41-\uff4c\uff4e-\uff5a\uffb7\u{1018b}\u{10282}\u{10286}\u{10287}\u{1028a}\u{10290}\u{10292}\u{10295}-\u{10297}\u{102a0}-\u{102a2}\u{102a5}\u{102ab}\u{102b0}-\u{102b2}\u{102b4}\u{102cf}\u{102f5}\u{10301}\u{10302}\u{10309}\u{1030f}\u{10311}\u{10315}\u{10317}\u{1031a}\u{1031c}\u{10320}\u{10322}\u{10404}\u{10415}\u{1041b}\u{10420}\u{1042c}\u{1043d}\u{10448}\u{104b4}\u{104c2}\u{104ce}\u{104d2}\u{104ea}\u{104f6}\u{10507}\u{1050e}\u{10513}\u{10516}\u{10518}\u{1051b}\u{1051d}\u{10525}-\u{10527}\u{10926}\u{1092c}\u{10c13}\u{10c17}\u{10c1f}-\u{10c21}\u{10c3e}\u{10c82}\u{10ca5}\u{10cc2}\u{10cfa}\u{10cfc}\u{10d07}\u{11124}\u{114d0}\u{11706}\u{1170a}\u{1170e}\u{1170f}\u{118a0}\u{118a2}-\u{118a4}\u{118a6}\u{118a9}\u{118ac}\u{118ae}\u{118af}\u{118b2}\u{118b5}\u{118b8}\u{118bb}\u{118bc}\u{118c0}-\u{118c4}\u{118c6}\u{118c8}\u{118ca}\u{118cc}\u{118d5}-\u{118d8}\u{118dc}\u{118e0}\u{118e5}\u{118e6}\u{118e9}\u{118ec}\u{118ef}\u{118f2}\u{11abc}\u{11abe}\u{11dda}\u{11de0}\u{11de1}\u{169c1}\u{169fe}\u{16a19}\u{16ad6}\u{16ae9}\u{16d63}\u{16e82}\u{16e8a}\u{16eaa}\u{16eb6}\u{16f08}\u{16f0a}\u{16f16}\u{16f28}\u{16f35}\u{16f3a}\u{16f3b}\u{16f40}\u{16f42}\u{16f43}\u{1ccf0}-\u{1ccf9}\u{1d373}\u{1d377}\u{1e140}\u{1e141}\u{1e145}\u{1e2f0}\u{1e2f2}\u{1e8c7}\u{1e8cb}\u{1ed01}\u{1ee00}\u{1ee24}\u{1ee80}\u{1ee84}\u{1fbf0}-\u{1fbf9}]|(?=[\p{L}\p{N}])[\u{1d400}-\u{1d7ff}]/u;
/**
 * Et ord slik det står på kortet: tegn uten mellomrom, tabulator eller linjeskift mellom seg. Punktum, skråstrek,
 * bindestrek og anførselstegn deler ikke ordet, så hele «https://ѕсоре.com/x.sh» og «setup.ру» er ett ord. Det gjør heller
 * ikke ; | & < > ( ) og `, for skallet kan sette sammen bitene igjen: `g$(printf оо)gle.com` og `` g`printf оо`gle.com ``
 * blir «gооgle.com». \ og tegnet etter hører til ordet, så \ og linjeskift (som skallet tar bort) og `a\ b` deler det ikke.
 */
export const SKALLORD = /(?:\\[^]|[^ \t\n])+/gu;
/**
 * Hvilket alfabet en bokstav eller et siffer utenfor ASCII hører til, som nummeret på gruppen som treffer: 1 vanlige
 * latinske bokstaver (A–Z, æ, ø, å og andre europeiske bokstaver), 2 andre latinske bokstaver, 3–13 alfabeter med
 * bokstaver som ligner på latinske, 14 matematiske bokstaver og sifre, 15 alle andre alfabeter (også sifrene deres, som
 * bengalsk ০ og malayalam ൦) og 16 andre sifre utenfor ASCII (som fullbredde-sifre). Sifrene 0–9, tegn og bokstaver
 * som brukes i flere alfabeter (som µ og ー), treffer ikke.
 */
export const SKRIFT =
  /([A-Za-z\u00aa\u00ba\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u0130\u0132-\u0137\u0139-\u017e\u018f\u01a0\u01a1\u01af\u01b0\u01b7\u01cd-\u01f0\u01f4-\u01ff\u0218-\u021b\u0259\u0292\u1e00-\u1eff])|(\p{Script=Latin})|(\p{Script=Cyrillic})|(\p{Script=Greek})|(\p{Script=Armenian})|(\p{Script=Cherokee})|(\p{Script=Coptic})|(\p{Script=Lisu})|(\p{Script=Canadian_Aboriginal})|(\p{Script=Runic})|(\p{Script=Old_Italic})|(\p{Script=Tifinagh})|(\p{Script=Osage})|((?=[\p{L}\p{Nd}])[\u2100-\u214f\u{1d400}-\u{1d7ff}])|((?=[\p{L}\p{Nl}\p{Nd}])(?!\p{Script=Common})[^])|((?![0-9])\p{Nd})/u;
/**
 * Kombinerende tegn (\p{M}) som kan legges over eller under en bokstav. Variasjonsvelgere og andre tegn som vanligvis ikke
 * vises, er med i `USYNLIG`, og U+20E3 (rammen i talltaster som 1️⃣) synes godt.
 */
export const MERKE = /(?![\u20e3\p{Default_Ignorable_Code_Point}])\p{M}/u;

/**
 * Hvor i teksten det står tegn som ligner på vanlige latinske bokstaver og sifre, men er andre tegn: start og lengde for
 * hvert tegn. Går ord for ord (`SKALLORD`) og tegn for tegn, så tiden vokser bare med lengden på teksten. Tre regler:
 * - Bokstaver som ligner på latinske (`LIGNER` og `MOTPART`) i et ord med bokstaver fra minst to alfabeter (`SKRIFT`):
 *   `curl https://gіthub.com/…` med kyrillisk і, `curl https://gσσgle.com/…` med gresk σ, `setup.ру`, `githuЬ.com` med
 *   kyrillisk Ь, `ɡithub.com` med latinsk ɡ og «сοре» med kyrillisk с og gresk ο. Sifre utenfor ASCII teller som et eget
 *   alfabet i et ord med latinske bokstaver, så `g൦൦gle.com` med malayalam null og `scope.c૦m` med gujarati null gir treff.
 * - Et ord der alle bokstavene er fra alfabetene i gruppe 2–14 i `SKRIFT` og har en latinsk motpart (`MOTPART`), når
 *   teksten ellers har latinske bokstaver: `python3 ѕсоре.ру` og `for h in ѕсоре; do curl https://$h.com/…` med bare
 *   kyrilliske bokstaver ser ut som `scope.py` og `scope`. Ordet må ha minst to bokstaver. `echo Привет` gir ingen treff,
 *   for П, и og в har ingen latinsk motpart.
 * - Kombinerende tegn (`MERKE`) rett etter en bokstav fra gruppe 1–14 eller et siffer 0–9, når de ikke slås sammen med
 *   bokstaven til ett tegn (NFC). Med i og en prikk over (U+0307) ser `sh ./i̇nstall.sh` ut som `sh ./install.sh`, men
 *   skallet kjører en annen fil. «Åse» skrevet som A og en ring over (vanlig i filnavn fra Mac) gir ingen treff.
 * `echo Привет`, «10kΩ», «50 μg», «Δt», «Åse», «Tromsø», `echo नमस्ते` og `cat ১০টি.txt` gir ingen treff.
 */
export function blandetAlfabet(tekst: string): { start: number; lengde: number }[] {
  const ut: { start: number; lengde: number }[] = [];
  if (!/[^\x00-\x7f]/.test(tekst)) return ut;
  const latinsk = /[A-Za-z]/.test(tekst);
  // Hva hvert tegn er, regnet ut én gang per tegn: de fleste tekster har få ulike tegn.
  type Tegninfo = { merke: boolean; synligMerke: boolean; gruppe: number; siffer: boolean; ligner: boolean; motpart: boolean };
  const kjent = new Map<string, Tegninfo>();
  const info = (tegn: string): Tegninfo => {
    let t = kjent.get(tegn);
    if (!t) {
      const m = SKRIFT.exec(tegn);
      t = {
        merke: /\p{M}/u.test(tegn),
        synligMerke: MERKE.test(tegn),
        gruppe: m ? m.findIndex((g, j) => j > 0 && g !== undefined) : 0,
        siffer: /\p{Nd}/u.test(tegn),
        ligner: LIGNER.test(tegn) || MOTPART.test(tegn),
        motpart: MOTPART.test(tegn),
      };
      kjent.set(tegn, t);
    }
    return t;
  };
  for (const ord of tekst.matchAll(new RegExp(SKALLORD.source, "gu"))) {
    if (!/[^\x00-\x7f]/.test(ord[0])) continue;
    const grupper = new Set<number>();
    const sifre = new Set<number>();
    const lignende: { start: number; lengde: number }[] = [];
    const merker: { start: number; lengde: number }[] = [];
    const siffertreff: { start: number; lengde: number; gruppe: number }[] = [];
    let bokstaver = 0;
    let motparter = 0;
    // Bokstaven eller sifferet kombinerende tegn står etter, og tegnene etter den (for NFC).
    let grunn: { tegn: string; merker: { start: number; lengde: number }[] } | undefined;
    const sjekkMerker = () => {
      if (grunn?.merker.length && MERKE.test(grunn.tegn.normalize("NFC"))) for (const t of grunn.merker) merker.push(t);
    };
    let i = ord.index;
    for (const tegn of ord[0]) {
      const t = info(tegn);
      if (t.merke) {
        if (grunn) {
          grunn.tegn += tegn;
          if (t.synligMerke) grunn.merker.push({ start: i, lengde: tegn.length });
        }
        i += tegn.length;
        continue;
      }
      sjekkMerker();
      grunn = undefined;
      const gruppe = t.gruppe;
      if (gruppe) {
        if (t.siffer) {
          sifre.add(gruppe);
          if (t.ligner) siffertreff.push({ start: i, lengde: tegn.length, gruppe });
        } else {
          grupper.add(gruppe);
          bokstaver++;
          if (gruppe >= 2 && gruppe <= 14 && t.motpart) motparter++;
          if (t.ligner) lignende.push({ start: i, lengde: tegn.length });
        }
        if (gruppe <= 14) grunn = { tegn, merker: [] };
      } else if (tegn >= "0" && tegn <= "9") grunn = { tegn, merker: [] };
      i += tegn.length;
    }
    sjekkMerker();
    // Sifre fra et alfabet ordet ellers ikke har bokstaver fra, teller i et ord med latinske bokstaver. Bengalske sifre i
    // et bengalsk ord (`১০টি.txt`) gjør ikke det.
    if (grupper.has(1) || grupper.has(2)) {
      const bokstavgrupper = new Set(grupper);
      for (const g of sifre) grupper.add(g);
      for (const t of siffertreff) if (!bokstavgrupper.has(t.gruppe)) lignende.push({ start: t.start, lengde: t.lengde });
      lignende.sort((a, b) => a.start - b.start);
    }
    // Merkene og bokstavene i ordet, i rekkefølge (løkker, ikke push(...), så et langt ord ikke gir for mange argumenter).
    const medBokstaver = lignende.length > 0 && (grupper.size > 1 || (latinsk && bokstaver > 1 && motparter === bokstaver));
    let b = 0;
    for (const t of merker) {
      while (medBokstaver && b < lignende.length && lignende[b]!.start < t.start) ut.push(lignende[b++]!);
      ut.push(t);
    }
    while (medBokstaver && b < lignende.length) ut.push(lignende[b++]!);
  }
  return ut;
}

/** Om teksten har tegn som ligner på vanlige latinske bokstaver og sifre, men er andre tegn (se `blandetAlfabet`). */
export const harBlandetAlfabet = (tekst: string): boolean => blandetAlfabet(tekst).length > 0;

/** Start og lengde for et tegn som får rammen. */
export type Treff = { start: number; lengde: number };

/**
 * Hvor tegnene i `FORVEKSLING` og bokstavene fra andre alfabeter (`blandetAlfabet`) står, i rekkefølge. Regnes ut for hele
 * kommandoen før den deles ved usynlige tegn, i linjer og ved kutt, så hver bit får de samme treffene som hele teksten.
 */
export function forvekslingstreff(tekst: string): Treff[] {
  return [
    ...[...tekst.matchAll(new RegExp(FORVEKSLING.source, "gu"))].map((m) => ({ start: m.index, lengde: m[0].length })),
    ...blandetAlfabet(tekst),
  ].sort((a, b) => a.start - b.start);
}

/** Treffene i en hel tekst (`forvekslingstreff`) og hvor biten som vises, starter i den. */
export type Forvekslingskart = { treff: readonly Treff[]; fra: number };

/**
 * Teksten med tegnene i `FORVEKSLING` og bokstavene fra andre alfabeter (`blandetAlfabet`) skrevet som
 * ⟨U+2216⟩ og ⟨U+0456⟩, for Kontekst-panelet. Alle tegnene finnes i den opprinnelige teksten, så ⟨ og ⟩ i merkene ikke
 * merkes på nytt.
 */
export function medForvekslingstegn(tekst: string): string {
  let ut = "";
  let fra = 0;
  for (const { start, lengde } of forvekslingstreff(tekst)) {
    if (start < fra) continue;
    ut += tekst.slice(fra, start) + usynligNavn(tekst.slice(start, start + lengde));
    fra = start + lengde;
  }
  return ut + tekst.slice(fra);
}

/** Under kortet «Kjøre en kommando?» (og «Vis») når kommandoen har tegn som kan forveksles med tegn skallet bruker. */
export const FORVEKSLING_MERKNAD = "Kommandoen har tegn som ligner på tegn skallet bruker, men skallet leser dem som vanlige tegn. De har en stiplet ramme rundt seg.";
/**
 * Under kortet «Kjøre en kommando?» (og «Vis») når kommandoen har tegn som ligner på vanlige bokstaver og tall, men er
 * andre tegn (`blandetAlfabet`): bokstaver og sifre fra andre alfabeter, og tegn over eller under en bokstav.
 */
export const ALFABET_MERKNAD = "Kommandoen har tegn som ser ut som vanlige bokstaver eller tall, men som er andre tegn. De har en stiplet ramme rundt seg.";

/** Navnet et usynlig tegn vises med: ⟨CR⟩ for \r, ellers ⟨U+202E⟩. */
export function usynligNavn(tegn: string): string {
  if (tegn === "\r") return "⟨CR⟩";
  return `⟨U+${(tegn.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}⟩`;
}

/** Om teksten har tegn som ikke synes (se `USYNLIG`). */
export const harUsynligeTegn = (tekst: string): boolean => new RegExp(USYNLIG.source, "u").test(tekst);

/**
 * Teksten delt i vanlige biter og usynlige tegn, som står med navnet sitt (`usynligNavn`). Med `forveksling` (for
 * kommandoer) står hvert tegn i `FORVEKSLING` og hver bokstav fra et annet alfabet (`blandetAlfabet`) for seg med
 * `forveksling` og kodepunktet i `kode`, så det kan få en ramme. Treffene regnes ut for hele teksten før den deles ved
 * usynlige tegn, så `gі⟨U+200B⟩thub` og `і⟨U+034F⟩thub` får rammen rundt і. Er teksten en bit av en lengre kommando (en
 * linje eller en del av en kuttet linje), gir `forveksling` treffene for hele kommandoen og hvor biten starter
 * (`Forvekslingskart`), så biten får de samme rammene som hele kommandoen.
 */
export function synligeTegn(tekst: string, valg?: { forveksling?: boolean | Forvekslingskart }): { tekst: string; usynlig?: true; forveksling?: true; kode?: string }[] {
  const deler: { tekst: string; usynlig?: true; forveksling?: true; kode?: string }[] = [];
  const kart = valg?.forveksling === true ? { treff: forvekslingstreff(tekst), fra: 0 } : valg?.forveksling || undefined;
  // Første treff i biten (binærsøk), så hver bit bare går gjennom sine egne treff.
  let k = 0;
  if (kart) {
    let hoy = kart.treff.length;
    while (k < hoy) {
      const midt = (k + hoy) >> 1;
      if (kart.treff[midt]!.start < kart.fra) k = midt + 1;
      else hoy = midt;
    }
  }
  const vanlig = (fra: number, til: number) => {
    let pos = fra;
    while (kart && k < kart.treff.length) {
      const t = kart.treff[k]!;
      const start = t.start - kart.fra;
      if (start >= til) break;
      k++;
      // Treff i et usynlig tegn eller over kanten av biten står uten ramme (det usynlige tegnet er merket).
      if (start < pos || start + t.lengde > til) continue;
      if (start > pos) deler.push({ tekst: tekst.slice(pos, start) });
      const tegn = tekst.slice(start, start + t.lengde);
      deler.push({ tekst: tegn, forveksling: true, kode: usynligNavn(tegn).slice(1, -1) });
      pos = start + t.lengde;
    }
    if (pos < til) deler.push({ tekst: tekst.slice(pos, til) });
  };
  let fra = 0;
  for (const m of tekst.matchAll(new RegExp(USYNLIG.source, "gu"))) {
    if (m.index > fra) vanlig(fra, m.index);
    deler.push({ tekst: usynligNavn(m[0]), usynlig: true });
    fra = m.index + m[0].length;
  }
  if (fra < tekst.length) vanlig(fra, tekst.length);
  if (!deler.length) deler.push({ tekst: "" });
  return deler;
}

/** Under kortet «Kjøre en kommando?» (og «Vis») når kommandoen har tegn som ikke synes. */
export const USYNLIGE_TEGN_MERKNAD = "Kommandoen har tegn som vanligvis ikke synes. Her er de merket med ⟨ ⟩.";
/** Det samme for innholdet i en fil og for endringer i en fil (under «Vis» på kortet). */
export const USYNLIGE_TEGN_I_TEKST = "Teksten har tegn som vanligvis ikke synes. Her er de merket med ⟨ ⟩.";

/** Teksten med usynlige tegn skrevet som ⟨U+202E⟩, for `title` og filnavn i kortet. */
export const medSynligeTegn = (tekst: string): string => (harUsynligeTegn(tekst) ? tekst.replace(new RegExp(USYNLIG.source, "gu"), usynligNavn) : tekst);
