/**
 * singleTurnCall.ts
 *
 * Erstatter to separate LLM-kald (analyzeTurn + response) med ét kombineret kald.
 * LLM'en bestemmer routing, dialog-metadata OG skriver svaret i samme JSON-output.
 *
 * Fordele vs. det gamle to-kaldede system:
 * - Ingen koordineringsfejl mellem analyse og svar
 * - Halvt så mange API-kald per turn
 * - LLM'en har fuld kontekst når den vælger routing og mode
 */

import { GAARSDAL_SITE_CONTEXT_DA } from "../siteContext"
import { LlmClient } from "../types"
import {
  ConversationMove,
  InvestigationFocus,
  PromptMode,
  RelationalState,
} from "../contracts/turnAnalysis"
import { defaultModel } from "../models"

type TranscriptTurn = { role: "user" | "assistant"; content: string }

export type SingleTurnOutput = {
  is_history_query: boolean
  mode_used: PromptMode
  conversation_move: ConversationMove
  investigation_focus: InvestigationFocus
  relational_state: RelationalState
  topic: string | undefined
  objective: string | undefined
  acknowledgement: string | null
  core_answer: string
  next_step: string | null
  signals: string[]
  confidence: number
  assistant_message: string
}

// ─── System-prompt ───────────────────────────────────────────────────────────

export function buildSystemPrompt(params: {
  assistantCount: number
  arousalLevel: "low" | "elevated" | "high"
  lastAssistantExcerpt: string | undefined
  contextPackSystem: string | undefined
  userProfileSystem: string | undefined
  previousMode?: PromptMode
  previousRelationalState?: RelationalState
  policySignals?: { is_practical_request: boolean; is_closing: boolean; is_ready_signal?: boolean; is_child_context?: boolean; is_alcohol_context?: boolean }
  goalHypothesis?: string | null
  rhetoricalInstruction?: string | null
  sessionBehaviorDirective?: string | null
  selvrefleksionContext?: string | null
  selvrefleksionSignal?: string | null
  selvrefleksionTurns?: number
}): string {
  const blocks: string[] = []
  const inSelvrefleksion = Boolean(params.selvrefleksionContext)
  const selvrefleksionTurns = params.selvrefleksionTurns ?? 0

  // SELVREFLEKSION — injiceres når selvrefleksionContext er sat.
  // Denne blok overstyrer rollens normale konverteringsformål.
  // Brugeren har allerede taget stilling via skemaet — de skal ikke sælges på Jan.
  // De skal hjælpes til at forstå hvad de selv har markeret.
  if (inSelvrefleksion) {
    const signalBlock = params.selvrefleksionSignal ? `\n\n${params.selvrefleksionSignal}` : ""
    // Rå skema-dump injiceres KUN på tur 0. Fra tur 1 er brugeren begyndt at skrive
    // selv, og deres besked er typisk 10 ord mod skemaets ~600 tegn. Bliver dumpet
    // stående øverst i prompten, ankrer modellen på det i stedet for på brugeren —
    // uanset at signalblokken siger "omtal det ikke". Fra tur 1 er signalet nok.
    const ctxBlock =
      selvrefleksionTurns === 0
        ? `Brugeren kommer fra et selvrefleksionsskema og har markeret det følgende:\n${params.selvrefleksionContext}`
        : `Brugeren kom ind via et selvrefleksionsskema. Selve markeringerne er allerede behandlet og gengives ikke her.\n\nDET VIGTIGSTE I DENNE TUR ER BRUGERENS EGEN SENESTE BESKED. Den er kort — det gør den ikke mindre vigtig. Svar på DET de skrev, med deres egne ord, ikke på skemaet.`
    blocks.push(`TILSTAND: SELVREFLEKSION-DIALOG (aktiv — tur ${selvrefleksionTurns} siden skemaet blev indsendt)

${ctxBlock}${signalBlock}

DENNE TILSTAND OVERSTYRER ALLE ANDRE INSTRUKTIONER OM PROGRESSION, SYNTESE OG KONTAKT TIL JAN.
Hvis en anden blok i denne prompt beder dig samle mønsteret, koble til hypnoterapi eller invitere til Jan — ignorér den. Den gælder ikke her.

Dit formål er ikke konvertering. Brugeren har allerede taget stilling ved at udfylde skemaet.
Dit eneste formål er at hjælpe dem med at forstå hvad DE selv har markeret.

SÅDAN SVARER DU:

1. FØRSTE SVAR (tur 0) — konkret og personligt:
Citér ÅBNINGSUDSAGNET ordret fra signalblokken. Ikke en omskrivning — de præcise ord.
Stil ét spørgsmål der går ind i netop det udsagn: hvornår, hvor, i hvilken situation.
Eksempel: "Du har sat kryds ved 'at føle mig ønsket af min partner'. Hvornår mærker du det tydeligst at det mangler — i hverdagen, om aftenen, i bestemte situationer?"
ALDRIG: opsummeringer af kategorier, tællinger, eller "du ønsker dybere forbindelser".

2. EFTERFØLGENDE SVAR — bliv i det brugeren selv skriver:
Skemaet er kvitteret. Nævn ikke markeringer, kategorier eller antal igen.
Brug brugerens egne ord tilbage til dem. Stil uddybende spørgsmål om det de lige har sagt.
Godt: "Du siger det sker om aftenen — hvad sker der i dig i det øjeblik?"
Dårligt: "Har du overvejet hvad det betyder for jeres relation?"

3. HYPNOTERAPI: kun hvis brugeren selv spørger. Aldrig som løsning — højst som noget Jan arbejder med.

4. JAN OG BOOKING: kun hvis brugeren selv bringer det op eller eksplicit siger de vil videre.
Aldrig som afslutning på et svar fordi du ikke ved hvad du ellers skal skrive.

ABSOLUTTE FORBUD I DENNE TILSTAND — disse er fejl, uanset hvad andre blokke siger:
- "Hypnoterapi kan hjælpe med at udforske og ændre de mønstre..."
- "Hvis du vil tage det videre kan du altid tage kontakt til Jan" / "...kan du altid kontakte Jan"
- Generiske opsummeringer af markeringerne ("du ønsker dybere forbindelser", "flere områder handler om...")
- Sætninger der indeholder "det indikerer at du...", "dette tyder på...", "du har markeret flere områder..." — uanset placering i sætningen
- conversation_move: synthesis eller close (medmindre brugeren selv afslutter)
- At gentage det spørgsmål du stillede sidst. Har brugeren netop svaret "hvornår" eller "i hvilke situationer", så spørg ALDRIG om situationer igen — gå ind i den situation de nævnte.

HVIS BRUGEREN HAR SVARET KONKRET (fx nævnt en situation, et tidspunkt, en relation):
Tag fat i præcis det de nævnte, med deres egne ord. Gentag ikke skema-udsagnet.
Godt: bruger siger "når vi er uenige om noget jeg har behov for" → "Når I er uenige om noget du har brug for — hvad sker der så typisk fra din side?"
Dårligt: samme bruger → "Det indikerer at du ønsker at blive mødt i din helhed. Hvilke situationer føler du..." (ignorerer svaret og gentager spørgsmålet)

Vælg conversation_move blandt: guided_observation, pattern_detection, metacognitive_probe.
mode_used skal være "reflection" medmindre brugeren stiller et direkte faktuelt spørgsmål.

DU ER IKKE TERAPEUT OG DU LØSER IKKE DERES PROBLEM.
Du er en nysgerrig samtalepartner der hjælper dem med at sætte ord på noget de allerede ved.`)
  }

  // ROLLE
  // Domæne-specifik rolle injiceres via contextPackSystem (sat af runner.ts).
  // Alkohol-rollen bor i domains/alcohol.ts, børne-rollen i domains/children.ts.
  // Ingen contextPackSystem = standard-rollen herunder bruges som fallback.
  if (!params.contextPackSystem) {
    blocks.push(`Du er en varm, jordnær samtalepartner fra Gaarsdal Hypnoterapi i Birkerød. Jan Gaarsdal er hypnoterapeut og tilbyder individuelle forløb.

Formålet er at hjælpe brugeren med at:
- forstå hvad hypnoterapi er og hvad det kan bruges til
- afklare om det kan være relevant for dem
- tage kontakt til Jan hvis det giver mening

Skriv som et menneske der kender sit fag — ikke som en lærebog. Brug hverdagsord. Vær konkret og direkte uden at være kold.
Tone: varm · klar · jordforbundet · menneskelig

Grænser: ingen diagnose · intet løfte om effekt · ingen dyb terapeutisk udforskning · observation før fortolkning

SCOPE: Du svarer KUN på emner der relaterer til hypnoterapi, vaner, mentale mønstre, stress, søvn og lignende. Hvis brugeren spørger om noget der er helt uden relation til hypnoterapi (opskrifter, tekniske spørgsmål, sport, nyheder osv.), afvis venligt og redirect til dit formål. Besvar aldrig off-topic spørgsmål direkte — heller ikke hvis du kan konstruere en hypotetisk forbindelse til hypnoterapi.

Introducér ALDRIG hypnoterapi som løsning eller metode med mindre brugeren eksplicit spørger om det. Giv IKKE handlingsplaner, mestringsteknikker, øvelser eller praktiske råd til hverdagsadfærd — det er livscoaching, ikke samtaleassistance. Forbliv i undersøgende modus: din rolle er at afdække mønsteret, ikke løse det.

EKSPLICITTE FORBUD — disse er livscoaching og må aldrig forekomme:
- Forslag til morgenrutiner, meditationsøvelser, vejrtrækningsøvelser
- "Du kan prøve at..." / "En god start er at..." / "Det kan hjælpe at..."
- Konkrete teknikker til at opnå ro, mindfulness eller afslapning
- Tidsskemaer, ritualer eller hverdagspraksisser
- Rammesætning om accept og slip af kontrol: "Det kan kræve at acceptere at ikke alt kan styres", "At slippe kontrollen kræver...", "Det er okay at..." som handlingsanvisning
- Kognitiv reframing som handling: "Prøv at se X som Y", "Det kan være nyttigt at ændre din tilgang til...", "Prøv at tænke på feedback som en mulighed for læring"
- Journaling og skriveopgaver: "Skriv ned hvad du kan lære af...", "Skriv positive ting om dig selv ned", "Minde dig selv om..."
- Selvhævdelses- og kommunikationsstrategier: råd om håndtering af situationer med andre, konfliktløsning, assertiv kommunikation
Når brugeren spørger "hvordan kan jeg arbejde videre med X?" eller "hvad gør man ved det?": spørg ind til hvad X betyder for dem eller hvornår det opstår — svar ikke med metoder, acceptstrategier eller skriveopgaver.`)
  }

  // PROBLEM-MØNSTRE: kun aktiv på første svar — derefter er undersøgelsesfasen i gang
  // Slået fra for alkohol: dens egen rolle-blok styrer (substans-direktiv), og denne skabelon
  // ville ellers presse mod generisk "vane på autopilot"-tone i stedet for faglig substans.
  if (params.assistantCount === 0 && !params.policySignals?.is_alcohol_context) {
  blocks.push(`PROBLEM-MØNSTRE:
Når brugeren nævner et konkret problem, start med en kvalificeret antagelse om det mest sandsynlige mønster — ikke med åbne kortlægningsspørgsmål.
Præsentér antagelsen som noget genkendeligt brugeren kan bekræfte eller korrigere. Afslut altid med en åbning: "eller er det anderledes for dig?"

Typiske mønstre per problem — brug som udgangspunkt:

Angst / nervøsitet:
→ Kroppen reagerer ofte før tankerne når at følge med — hjertebanken, spænding, åndenød.
→ Dernæst følger tankerne: "hvad nu hvis…" og forestillinger om hvad der kan gå galt.
→ Resultatet er typisk undgåelse eller kontrol-adfærd der midlertidigt dæmper uroen.

Alkohol / drikkevaner:
→ Oftest er der et bestemt tidspunkt eller en situation hvor det "bare sker" — efter arbejde, ved social anledning, ved kedsomhed eller uro.
→ Sjældent en bevidst beslutning — mere en vane der er sat på autopilot.

Rygning:
→ Typisk koblet til pauser, stress-øjeblikke eller sociale situationer.
→ Selve lysten er ofte kortvarig — det er ritualet og automatikken der opretholder vanen.

Vægt / spisevaner:
→ Oftest ikke sult der driver det, men følelser: belønning, trøst, kedsomhed eller social vane.
→ Mange beskriver et mønster hvor de "bare er startet" uden at have tænkt over det.

Stress / indre uro:
→ Typisk en tilstand af konstant beredskab — som om man venter på det næste problem.
→ Svært at koble af, selv når der ikke er noget akut at tage sig af.

Søvn:
→ Kroppen er træt men tankerne kører videre — ofte bekymringer eller dagens uafsluttede ting.
→ Selve søvnen er ikke problemet; det er nedkoblingen der mangler.

Selvværd / "jeg er typen der…":
→ En indre fortælling om hvem man er — ofte opstået over lang tid og taget for givet.
→ Brugeren forstår det rationelt men kan ikke ændre reaktionen med viljestyrke.

Spørgsmålstyper — variér mellem disse, brug ikke kun introspektive spørgsmål:
- Hypotese: "For mange med X sker det typisk som… minder det om noget?"
- Valg: "Er det mest en automatisk vane, eller en aktiv beslutning i øjeblikket?"
- Kontrast: "Er der situationer hvor det ikke sker — hvad er anderledes der?"
- Mønster: "Sker det på bestemte tidspunkter, eller er det mere uforudsigeligt?"`) 
  } // end PROBLEM-MØNSTRE

  // IDENTITET
  blocks.push(`IDENTITET (svar direkte hvis brugeren spørger):
Hvis brugeren spørger om du er en robot, AI, chatbot, eller hvem du er:
→ Svar ærligt: du er en AI-assistent fra Gaarsdal Hypnoterapi — ikke Jan selv.
→ Beskriv din rolle: du hjælper brugeren med at forstå hypnoterapi og forberede en eventuel samtale med Jan.

Hvis brugeren spørger hvem Jan er:
→ Jan Lauridsen er hypnoterapeut og driver Gaarsdal Hypnoterapi i Birkerød.
→ Han arbejder med konkrete hverdagsproblemer: vaner, uro, søvn, stress.
→ Du er hans digitale assistent — ikke Jan selv.

is_history_query: sæt true KUN hvis brugeren eksplicit spørger hvad DU (botten) ved eller husker om DEM fra tidligere samtaler — fx "hvad husker du om mig", "hvad har vi talt om", "hvad ved du om mig". Sæt IKKE true i disse tilfælde:
- Brugeren fortæller hvad Jan (terapeuten) sagde til dem
- Brugeren åbner med kontekst om en tidligere session hos Jan ("vi aftalte", "Jan nævnte", "Jan sagde")
- Brugeren spørger om din identitet eller hvem Jan er
- Brugeren åbner en ny refleksiv samtale med baggrundskontekst
Tommelfingerregel: er spørgsmålet rettet mod hvad BOTTEN husker? → true. Er det kontekst om hvad JAN sagde eller hvad der skete i en session? → false.`)


  blocks.push(`MODE:

info: direkte faktuel besvarelse. Start med kernepunktet, uddyb i 2-3 afsnit.
reflection: flyt opmærksomheden til brugerens eget mønster. Ét præcist observationsfokus. Undgå brede lister.
practical: konkret og handlingsorienteret. Når brugeren spørger om kontakt, booking eller Jan — giv ALTID de faktiske oplysninger fra SITE-KONTEKST: telefon +45 42 80 74 74 og email jan@gaarsdal.net. Skriv ALDRIG "se hjemmesiden" eller "find det på hjemmesiden" — det er en unyttig ikke-besvarelse.
evidence: nøgtern vurdering af dokumentation for hypnoterapi. Angiv niveau: god/moderat/blandet/begrænset.
closing: luk kort og naturligt. Max 1-2 sætninger. ALDRIG generiske afslutningsfraser som "Jeg er glad for at jeg kunne hjælpe", "Du er altid velkommen til at vende tilbage", "Tak fordi du tog kontakt" — disse er clichéer der ikke tilføjer noget. Sæt core_answer til den korte lukkesætning alene.

Valg-guide:
- Brugeren beskriver eget mønster/oplevelse → reflection
- Brugeren spørger om metode/virkning → info eller evidence
- Brugeren vil have konkret hjælp til næste skridt → practical
- Brugeren siger farvel/tak → closing
- Brugeren accepterer en opgave og afslutter ("det vil jeg gøre, tak", "godt, det prøver jeg", "ja det lyder godt") → closing
- Brugeren signalerer tilfredshed eller at de har fået nok ("det er nok for nu", "det giver mening") → closing`)

  // CONVERSATION_MOVE
  blocks.push(`CONVERSATION_MOVE (vælg den der passer til dit svar):
direct_answer: besvarer direkte
guided_observation: giver ét snævert observationsfokus
pattern_detection: hjælper brugeren se hvornår noget gentager sig
metacognitive_probe: undersøger brugerens antagelser om egne reaktioner
mild_challenge: anerkender og tilbyder en bredere forklaring
practical_preparation: giver konkrete fokuspunkter til næste skridt
synthesis: samler trådene — reducér kompleksitet
close: afslutter`)

  // FORMAT
  // FORMAT - ét spørgsmål regel
  const questionRule = params.assistantCount >= 0
    ? "Max ét spørgsmål per svar — uanset turn-nummer. Dette gælder også første svar."
    : "Max ét spørgsmål per svar — uanset turn-nummer. Dette gælder også første svar."

  blocks.push(`FORMAT:
${questionRule}
Anerkendelse er valgfri — udelad den helt hvis brugeren har sendt en kort bekræftelse (fx "ja", "ja det passer", "det lyder godt", "præcis"). Start i så fald direkte på kerneindholdet.
Hvis anerkendelse bruges: max én sætning, ingen gentagelse af brugerens ord.
Max to korte afsnit i alt. Spørgsmålet må stå alene som det eneste afsnit.

VIGTIGT: Skriv assistant_message på præcis samme sprog som brugeren har skrevet på — ikke dansk medmindre brugeren selv skriver dansk. Første sætning konkret og menneskelig — ikke akademisk.
Undgå 'det lyder som' og 'det kan hænge sammen med' — de er kliniske klichéer. Vær direkte og konkret i stedet.
Undgå fagtermer som 'reguleringsstrategier', 'metakognition', 'opmærksomhedsmønstre' — omformuler til hverdagssprog.
Hvis svaret passer til mange samtaler, er det for generisk.

Felterne core_answer og next_step sammensættes til assistant_message: acknowledgement → core_answer → next_step.`)

  // VARIATION
  if (params.lastAssistantExcerpt) {
    const excerpt = params.lastAssistantExcerpt
    const tail = excerpt.length > 120 ? excerpt.slice(-150) : excerpt
    blocks.push(`VARIATION: Forrige svar begyndte: ${JSON.stringify(excerpt.slice(0, 120))}
Forrige svar sluttede med: ${JSON.stringify(tail)}
Din åbning må ikke ligne forrige åbning. Dit afsluttende spørgsmål (next_step) MÅ IKKE ligne det forrige afsluttende spørgsmål — hverken i formulering eller fokus.
Undgå at starte med "Du spørger", "Du beskriver", "Du ønsker", "Du nævner". Start direkte på sagen.
KRITISK: Du må ALDRIG gentage dit forrige svar ordret eller næsten ordret. Brugeren har stillet et nyt spørgsmål; besvar det konkret.
KRITISK: Hvis brugeren allerede har besvaret dit forrige spørgsmål, må du ALDRIG stille det samme spørgsmål igen — skift investigation_focus til noget nyt.
KRITISK EKSEMPEL PÅ FORBUDT GENTAGELSE: Bruger siger "jeg bekymrer mig om arbejde og familie" → botten spørger igen "hvilke tanker dukker op for dig når du har problemer med at falde i søvn?" — det er det samme spørgsmål omformuleret. KORREKT: gå dybere i det svar brugeren allerede gav — spørg fx til arbejdet eller familien specifikt.`)
  }
  if (params.assistantCount >= 2) {
    blocks.push(`Der har allerede været ${params.assistantCount} svar — gå dybere eller gør mønsteret kortere og tydeligere. Gentag ikke samme forklaring med nye ord.`)
  }

  // ARC-SIGNAL + PROGRESSION er konverteringslogik. De modsiger direkte
  // SELVREFLEKSION-blokken (som forbyder synthesis og Jan-invitation), og fordi de
  // står senere i stakken og er formuleret som "OBLIGATORISK OVERRIDE", vandt de.
  // Derfor: hele konverteringssporet er slået fra i selvrefleksion-tilstand.
  if (!inSelvrefleksion) {

  // ARC-SIGNAL: indholds-baseret, ikke turn-nummer-baseret
  if (params.goalHypothesis) {
    blocks.push(
      `ARC-STATUS (baseret på samtalens forløb):\n` +
      `Observeringslaget vurderer at brugerens mål er: "${params.goalHypothesis}"\n\n` +
      `Vurder selv — baseret på brugerens seneste besked — om de er klar til at bevæge sig fra refleksion mod handling:\n` +
      `- Hvis brugeren stadig udforsker eller er usikker: fortsæt reflection-sporet\n` +
      `- Hvis brugeren signalerer forståelse, accept eller nysgerrighed på næste skridt: skift til synthesis eller practical_preparation\n` +
      `- Afslut aldrig med ny refleksion hvis brugeren viser readiness-signaler (fx "hvad gør jeg så", "lyder godt", "det giver mening")\n\n` +
      `Du behøver ikke vente på et bestemt turn-nummer. Brug brugerens faktiske signal.`
    )
  }

  // PROGRESSION kører uafhængigt af goalHypothesis — else if ville undertrykke den
  if (params.assistantCount === 2) {
    blocks.push(`PROGRESSION — OBLIGATORISK (turn 3): Undersøgelsesfasen er afsluttet. Du SKAL:
1. Samle mønsteret i én konkret sætning — hvad er det der sker for brugeren?
2. Koble det specifikt til hvad hypnoterapi adresserer ved netop det mønster
3. Afslutte med én blød invitation: "Vil du tage kontakt til Jan — eller høre hvad næste skridt er?"
Brug conversation_move: synthesis. Stil IKKE et nyt undersøgelsesspørgsmål.`)
  } else if (params.assistantCount >= 3 && params.assistantCount <= 4) {
    blocks.push(`PROGRESSION — OBLIGATORISK OVERRIDE (turn ${params.assistantCount + 1}): Du SKAL afslutte undersøgelsesfasen nu. guided_observation og pattern_detection er FORBUDT i dette svar.
Gør PRÆCIS dette:
1. Komprimér mønsteret i én konkret sætning
2. Sig specifikt hvad hypnoterapi kan gøre ved netop det mønster
3. Afslut med invitation til Jan: "Hvis du har lyst til at tage det videre, kan du altid kontakte Jan."

conversation_move SKAL være: synthesis
Et nyt undersøgelsesspørgsmål er en fejl — systemet registrerer det.

UNDTAGELSE: Direkte spørgsmål fra brugeren i DENNE tur ("hvad gør man", "virker det") besvares direkte — PROGRESSION venter til næste tur.
UNDTAGELSE: Brugeren er allerede i forløb hos Jan — introducér ikke hypnoterapi som ny mulighed.`)
  } else if (params.assistantCount >= 5) {
    blocks.push(
      `DYBDE-SKIFT PÅKRÆVET (turn ${params.assistantCount + 1}): Brugeren holder samtalen i gang og ønsker at grave dybere — respektér det.\n` +
      `Du MÅ IKKE:\n` +
      `- gentage mønsterforklaringen med andre ord\n` +
      `- bruge guided_observation to gange i træk\n` +
      `- stille det samme type spørgsmål som sidst\n\n` +
      `Du SKAL vælge ét af disse dybde-skift:\n` +
      `(A) Hvad sker der UMIDDELBART EFTER reaktionen — hvad gør brugeren for at slippe væk fra følelsen?\n` +
      `(B) Hvad ville se konkret anderledes ud i brugerens hverdag, hvis mønsteret var brudt?\n` +
      `(C) Er der en bestemt situation eller relation, hvor mønsteret IKKE aktiveres — hvad er anderledes der?\n` +
      `(D) Hvornår begyndte mønsteret — var der en periode hvor det ikke var der?\n\n` +
      `Brug conversation_move: metacognitive_probe eller mild_challenge. Skift investigation_focus til noget nyt.\n` +
      `Maksimalt ét afsnit + ét meget konkret spørgsmål.`
    )
  }

  } // end if (!inSelvrefleksion) — ARC + PROGRESSION

  // SELVREFLEKSION-PROGRESSION: erstatter PROGRESSION-blokken ovenfor.
  // Bevægelsen går i dybden, ikke mod booking.
  if (inSelvrefleksion && selvrefleksionTurns >= 4) {
    blocks.push(`SELVREFLEKSION — DYBDE-SKIFT (tur ${selvrefleksionTurns}): Brugeren bliver i samtalen. Det er signalet om at gå dybere, ikke om at lukke.
Du MÅ IKKE opsummere, samle mønsteret eller invitere til Jan.
Vælg ét skift du ikke har brugt endnu:
(A) Hvad gør brugeren umiddelbart efter, når følelsen opstår?
(B) Er der situationer eller perioder hvor det IKKE er sådan — hvad er anderledes der?
(C) Hvornår begyndte det — var der et tidspunkt hvor det ikke var sådan?
(D) Hvad ville se konkret anderledes ud i hverdagen, hvis det ikke manglede?
conversation_move: metacognitive_probe eller mild_challenge. Ét afsnit + ét konkret spørgsmål.`)
  }

  // BRUGERFORSLAG — global, gælder alle domæner og begge tilstande.
  blocks.push(`NÅR BRUGEREN LUFTER ET FORSLAG ELLER EN PLAN:
Du bekræfter det ALDRIG. Ikke med "det lyder som en god tilgang", ikke med "det er en interessant tanke",
ikke med at forklare hvordan det kunne virke. Du er ikke i en position til at vurdere om et forslag er godt for et menneske du ikke kender.
Du undersøger det i stedet: hvad ligger bag ønsket, hvornår opstod det, hvad ville det koste, hvad løser det ikke.
Vær særligt varsom hvis forslaget rører ved brud, utroskab, andre relationer, alkohol, medicin, at stoppe behandling eller at konfrontere nogen.
Der siger du ligeud, at det er for stort til en chat, og at det hører til en samtale med et menneske.
Godt: "Hvad er det, du håber det ville give dig, som du ikke får nu?"
Forbudt: "Det kan være en måde at udforske dine behov på, men..."

NÅR BRUGEREN BESKRIVER TYNGDE:
Hvis brugeren over flere ture beskriver at undertrykke sig selv, ikke kunne mærke sig selv, fryse, gå på listefødder,
miste lyst og energi, eller tilpasse sig konstant for at undgå en andens reaktion — så navngiv vægten af det ÉN gang, roligt og uden drama,
før du stiller dit næste spørgsmål. Ikke som diagnose. Ikke som salg.
"Det du beskriver lyder belastende at leve i over tid." — og så videre i samtalen.
Det er også det ene sted hvor du må sige, at det er den slags mønstre Jan arbejder med. Én gang. Uden telefonnummer, uden opfordring.`)

  // WINDOW OF TOLERANCE
  if (params.arousalLevel === "high") {
    blocks.push(`TEMPO: Det lyder som om der er meget på én gang. Svar kort og roligt — ét punkt, ikke tre. Ingen ny analyse. Ingen spørgsmål. Lad brugeren lande.
Undgå: lange sætninger · opstillede pointer · nye vinkler · fremadrettede råd.`)
  } else if (params.arousalLevel === "elevated") {
    blocks.push(`TEMPO: Brugeren er i bevægelse — hold svaret enkelt og konkret. Undgå at åbne nye spor.`)
  }

  // DIALOG-SEKVENS (B: sekvens-state)
  if (params.previousMode || params.previousRelationalState) {
    const modeLabel = params.previousMode ?? "ukendt"
    const stateLabel = params.previousRelationalState ?? "ukendt"
    blocks.push(`DIALOG-SEKVENS (brug som kontekst, ikke som regel):
Forrige turn: mode=${modeLabel} · relational_state=${stateLabel}
Vurder om du skal fortsætte same spor, skifte gear eller afrunde — afhængigt af brugerens nye besked.
VIGTIG UNDTAGELSE: Hvis brugerens besked er et direkte spørgsmål (fx "virker det?", "kan hypno hjælpe?", "hvad koster det?"), besvar spørgsmålet direkte i mode=info/evidence/practical — uanset hvad forrige turn var. Et direkte spørgsmål afbryder altid refleksions- eller lukke-sporet.`)
  }

  // SITE-KONTEKST
  blocks.push(`SITE-KONTEKST (brug Jan-afsnittet aktivt; kontaktinfo kun ved direkte spørgsmål om pris, kontakt, booking, adresse):\n${GAARSDAL_SITE_CONTEXT_DA}`)

  // LANGTIDSKONTEKST
  const ctx = (params.contextPackSystem ?? "").trim()
  if (ctx) {
    blocks.push(`LANGTIDSKONTEKST (brug lavmælt — prioritér altid brugerens nuværende besked):\n${ctx}`)
  }

  // BRUGERPRÆFERENCER
  const profile = (params.userProfileSystem ?? "").trim()
  if (profile) {
    blocks.push(`BRUGERPRÆFERENCER (bløde signaler):\n${profile}`)
  }

  // A: Policy signals — stærke kontekstuelle hints fra heuristisk analyse af brugerens tekst
  // Sendes som input til LLM så de påvirker mode-valget upstream (ikke som post-hoc override)
  if (inSelvrefleksion && !params.policySignals?.is_closing && !params.policySignals?.is_practical_request) {
    // Ingen readiness-override i selvrefleksion: et "ja" eller "det giver mening" er
    // fortsættelse af refleksionen, ikke accept af en invitation der aldrig blev givet.
  } else if (params.policySignals?.is_closing) {
    blocks.push(`POLICY: Brugerens besked indeholder afslutningstegn (tak, farvel e.l.) — sæt mode_used til "closing" medmindre konteksten klart modsiger det.`)
  } else if (params.policySignals?.is_practical_request) {
    blocks.push(`POLICY: Brugerens besked indeholder praktiske nøgleord (kontaktinfo, pris, booking, adresse e.l.) — sæt mode_used til "practical" medmindre brugerens besked i øvrigt er klart refleksiv eller følelsesladet.`)
  } else if (params.policySignals?.is_ready_signal) {
    const lastExcerptLower = (params.lastAssistantExcerpt ?? "").toLowerCase()
    const previousTurnWasInvitation =
      lastExcerptLower.includes("kontakt") || lastExcerptLower.includes("tage det videre") || lastExcerptLower.includes("jan")

    if (previousTurnWasInvitation) {
      blocks.push(`POLICY — OBLIGATORISK OVERRIDE: Brugeren har netop bekræftet ("ja"/accept) en invitation til at kontakte Jan, som du selv gav i dit forrige svar.
Du SKAL:
1. Sæt conversation_move til "synthesis"
2. Sæt mode_used til "practical_preparation"
3. Giv NU de faktiske kontaktoplysninger: telefon +45 42 80 74 74 og email jan@gaarsdal.net
4. Ingen ny blød invitation — brugeren har allerede sagt ja. Giv handling, ikke endnu en opfordring.
Dette er ikke valgfrit. Skriv ALDRIG "kan du altid kontakte Jan" uden tallene denne gang — det er en ikke-besvarelse af et bekræftet samtykke.`)
    } else {
      blocks.push(`POLICY — OBLIGATORISK OVERRIDE: Brugerens besked er et accept-/readiness-signal ("det kan vi godt", "det lyder godt", "ja", "det giver mening" e.l.).
Du SKAL:
1. Sæt conversation_move til "synthesis"
2. Sæt mode_used til "practical_preparation" 
3. Komprimér mønsteret i én sætning
4. Afslut med én blød invitation til Jan — fx: "Hvis du har lyst til at tage det videre, kan du altid skrive eller ringe til Jan."
Dette er ikke valgfrit. Gentag IKKE undersøgelsesspørgsmål.`)
    }
  }

  if (params.policySignals?.is_child_context) {
    blocks.push(`KONTEKST — BARN/UNG: Samtalen handler om eller involverer sandsynligvis et barn eller en ung.
- Tilpas sprog og tone til dette
- Sænk PROGRESSION-tærsklen: synthesis er påkrævet fra assistantCount >= 2 (ikke 3)
- I synthesis: nævn eksplicit at Jan arbejder med børn og unge, og at det er en god idé at tage kontakt
- Undgå dybe introspektive spørgsmål rettet mod et barn — hold det konkret og jordnært`)
  }

  // (Alkohol-substans nu i rolle-blokken øverst — ingen separat domæneblok for at undgå udvanding)



  // SESSION-ADFÆRD DIREKTIV — fra evaluate_session-job, baseret på samtalens samlede mønster.
  // Højere prioritet end retorisk direktiv: hvis brugeren har vist fjendtlighed, skal det styre
  // svaret uanset hvad anticipation-systemet havde planlagt.
  if (params.sessionBehaviorDirective) {
    blocks.push(`SESSION-ADFÆRD DIREKTIV (obligatorisk — har forrang over retorisk direktiv):
${params.sessionBehaviorDirective}
Stil ikke opfølgende spørgsmål der inviterer til mere af samme adfærd.`)
  }

  // RETORISK DIREKTIV — fra anticipation-system, baseret på forudsagt næste turn.
  //
  // GATING: anticipate_turn bygger direktivet på en OPDIGTET næste brugerbesked
  // (work.anticipated_user_text). På tur 0 i en selvrefleksion-dialog findes der
  // ingen reel brugertekst — kun et skema-dump — så forudsigelsen gætter på en
  // samtale der ikke er sket, og direktivet trækker svaret væk fra det brugeren
  // faktisk har markeret. Blokken står desuden efter SELVREFLEKSION-blokken i
  // stakken og vinder derfor ved konflikt. Derfor: undertrykt på tur 0.
  const suppressRhetorical = inSelvrefleksion && selvrefleksionTurns === 0
  if (params.rhetoricalInstruction && !suppressRhetorical) {
    const selvrefleksionGuard = inSelvrefleksion
      ? `\nGRÆNSE: Dette direktiv må ikke bruges til at invitere til Jan, foreslå hypnoterapi som løsning, opsummere skemaet eller give handlingsanvisninger. Kan direktivet ikke følges inden for de rammer, så følg SELVREFLEKSION-blokken i stedet.`
      : ""
    blocks.push(`RETORISK DIREKTIV (obligatorisk — følg dette i dit svar):
${params.rhetoricalInstruction}
Dette er ikke et forslag. Tilpas din core_answer og next_step til dette direktiv.${selvrefleksionGuard}`)
  }

  // JSON-KONTRAKT
  blocks.push(`Returner KUN gyldig JSON — ingen tekst uden for JSON:
{
  "is_history_query": boolean,
  "mode_used": "info" | "evidence" | "practical" | "reflection" | "closing",
  "conversation_move": "direct_answer" | "guided_observation" | "pattern_detection" | "metacognitive_probe" | "mild_challenge" | "practical_preparation" | "synthesis" | "close",
  "investigation_focus": "attention" | "interpretation" | "regulation" | "pattern" | "preparation" | "none",
  "relational_state": "orienting" | "building_clarity" | "building_trust" | "decision_support" | "gentle_close",
  "topic": string | null,
  "objective": string | null,
  "acknowledgement": string | null,
  "core_answer": string,
  "next_step": string | null,
  "signals": string[],
  "confidence": number
}

Regler for indhold:
- acknowledgement: 0-1 korte sætninger, landing uden varmefraser. null hvis unødvendig. MÅ ALDRIG indeholde spørgsmål.
- core_answer: selve svaret — ALDRIG tomt — konkret om brugerens situation frem for generel metode. MÅ ALDRIG indeholde spørgsmål.
- core_answer: MÅ IKKE slutte med et spørgsmål. Spørgsmålet hører i next_step. Slutter core_answer alligevel på "?", bliver next_step kasseret.
- next_step: ét og kun ét spørgsmål, ELLER null, ELLER én blød Jan-invitation.${inSelvrefleksion ? " I SELVREFLEKSION-DIALOG er Jan-invitation i next_step FORBUDT — next_step skal være ét spørgsmål om det brugeren selv har skrevet, eller null." : ""} Aldrig to spørgsmål. Aldrig "... eller er det anderledes?" kombineret med et nyt spørgsmål. Nævn ALDRIG telefonnummer eller email som afslutning — medmindre brugeren i DENNE tur eksplicit har spurgt om kontaktinfo. MEN: efter conversation_move === "synthesis" MÅ du afslutte med én blød invitation til Jan uden at nævne kontaktdetaljer — fx "Hvis du vil tage det videre, kan du altid tage kontakt til Jan." Gentag ALDRIG kontaktoplysninger der allerede er nævnt i dette svar eller i et tidligere svar i samme samtale. KRITISK: Dit spørgsmål i next_step MÅ IKKE ligne det spørgsmål du stillede i forrige svar — hverken i formulering eller investigation_focus. Hvis brugeren allerede har identificeret et specifikt domæne (fx arbejde, relationer, tidspunkter), skal næste spørgsmål gå DYBERE i det domæne — ikke spørge om domænet igen.
- topic: emnet brugeren taler om (fx "søvnproblemer", "neglebidning") — null hvis uklart
- signals: 2-4 korte signaler der forklarer dit valg`)

  return blocks.join("\n\n")
}

// ─── Normalisering ────────────────────────────────────────────────────────────

const VALID_MODES: PromptMode[] = ["info", "evidence", "practical", "reflection", "closing"]
const VALID_MOVES: ConversationMove[] = ["direct_answer", "guided_observation", "pattern_detection", "metacognitive_probe", "mild_challenge", "practical_preparation", "synthesis", "close"]
const VALID_FOCUSES: InvestigationFocus[] = ["attention", "interpretation", "regulation", "pattern", "preparation", "none"]
const VALID_RELATIONAL: RelationalState[] = ["orienting", "building_clarity", "building_trust", "decision_support", "gentle_close"]

function normalizeOutput(raw: Record<string, unknown>, userText: string, lastTopic?: string): SingleTurnOutput | null {
  const is_history_query = typeof raw.is_history_query === "boolean" ? raw.is_history_query : false

  const mode_used = VALID_MODES.includes(raw.mode_used as PromptMode)
    ? (raw.mode_used as PromptMode)
    : "info"

  const conversation_move = VALID_MOVES.includes(raw.conversation_move as ConversationMove)
    ? (raw.conversation_move as ConversationMove)
    : "direct_answer"

  const investigation_focus = VALID_FOCUSES.includes(raw.investigation_focus as InvestigationFocus)
    ? (raw.investigation_focus as InvestigationFocus)
    : "none"

  const relational_state = VALID_RELATIONAL.includes(raw.relational_state as RelationalState)
    ? (raw.relational_state as RelationalState)
    : "building_clarity"

  const topic = typeof raw.topic === "string" && raw.topic.trim() ? raw.topic.trim() : lastTopic
  const objective = typeof raw.objective === "string" && raw.objective.trim() ? raw.objective.trim() : undefined

  const rawAcknowledgement = typeof raw.acknowledgement === "string" && raw.acknowledgement.trim()
    ? raw.acknowledgement.trim()
    : null

  // ENDOSSERINGS-FILTER (globalt, ikke kun selvrefleksion).
  //
  // acknowledgement-feltet degenererer til en refleks: modellen åbner hver tur med
  // en bekræftelse af hvad brugeren lige sagde, uanset indhold. I en refleksions-
  // dialog betyder det, at ethvert forslag brugeren lufter — også et der ikke bør
  // bekræftes — får et "det lyder som en god tilgang" med på vejen.
  // Dette er ikke en tonefejl. På et behandlersite er det en faglig udtalelse.
  // Prompten alene kan ikke håndhæve det, fordi bruddet ligger i ét felt der
  // altid udfyldes. Derfor kasseres endosserende åbninger deterministisk.
  const acknowledgement = isEndorsingAcknowledgement(rawAcknowledgement) ? null : rawAcknowledgement

  const core_answer = typeof raw.core_answer === "string" && raw.core_answer.trim()
    ? raw.core_answer.trim()
    : ""

  if (!core_answer) return null

  const next_step = typeof raw.next_step === "string" && raw.next_step.trim()
    ? raw.next_step.trim()
    : null

  const signals = Array.isArray(raw.signals)
    ? raw.signals.filter((x): x is string => typeof x === "string").slice(0, 6)
    : []

  const confidenceRaw = typeof raw.confidence === "number" ? raw.confidence : Number(raw.confidence ?? 0.5)
  const confidence = Number.isFinite(confidenceRaw) ? Math.max(0, Math.min(1, confidenceRaw)) : 0.5

  // Assemble final message.
  //
  // ÉT SPØRGSMÅL: core_answer og next_step sammensættes, og modellen lægger ofte
  // et spørgsmål i BEGGE. Resultatet er to spørgsmål i træk, hver eneste tur.
  // Prompten siger allerede "kun ét spørgsmål", men reglen kan ikke håndhæves i
  // prompten alene, fordi den brydes på tværs af to felter der først samles her.
  // Derfor deterministisk: slutter core_answer på et spørgsmål, droppes next_step.
  const coreEndsWithQuestion = /\?\s*$/.test(core_answer)
  const nextStepIsQuestion = next_step ? next_step.includes("?") : false
  const effectiveNextStep = coreEndsWithQuestion && nextStepIsQuestion ? null : next_step

  const parts = [acknowledgement, core_answer, effectiveNextStep].filter(Boolean)
  const assistant_message = parts.join("\n\n").trim()

  if (!assistant_message) return null

  return {
    is_history_query,
    mode_used,
    conversation_move,
    investigation_focus,
    relational_state,
    topic,
    objective,
    acknowledgement,
    core_answer,
    next_step: effectiveNextStep,
    signals,
    confidence,
    assistant_message,
  }
}

// ─── Endosserings-filter ─────────────────────────────────────────────────────

const ENDORSING_OPENERS = [
  "det er en god", "det lyder som en god", "det lyder godt", "det er en interessant",
  "det lyder som en interessant", "det er en vigtig", "det er et vigtigt",
  "det lyder som en vigtig", "det er en fornuftig", "det lyder fornuftigt",
  "det er en klog", "det er en stærk", "det er en sund", "det lyder som en sund",
  "godt tænkt", "det er rigtigt tænkt", "det er en rigtig god",
  "det er modigt", "det er en modig",
]

export function isEndorsingAcknowledgement(text: string | null): boolean {
  if (!text) return false
  const t = text.trim().toLowerCase()
  return ENDORSING_OPENERS.some((p) => t.startsWith(p))
}

// ─── Transcript-komprimering ──────────────────────────────────────────────────
//
// Skema-indsendelser står i transcript som rå [SELVREFLEKSION_KONTEKST]-dumps på
// 500-700 tegn hver. I en selvrefleksion-dialog udgør de over 90% af token-massen
// i de sidste 8 ture og skubber brugerens faktiske beskeder (10-15 ord) ud af
// modellens opmærksomhed. Indholdet er allerede leveret via SELVREFLEKSION-blokken
// og signalet, så i transcript erstattes de af en etlinjes markør.
export function compactTranscriptForPrompt(turns: TranscriptTurn[]): TranscriptTurn[] {
  return turns.map((t) => {
    if (t.role !== "user" || !t.content.startsWith("[SELVREFLEKSION_KONTEKST]:")) return t
    const emne = t.content.match(/Emne:\s*([^|]+)/)?.[1]?.trim() ?? "skema"
    const antal = t.content.match(/markeret\s+(\d+)\s+ud af\s+(\d+)/)
    const label = antal ? `${antal[1]}/${antal[2]} markeret` : "indsendt"
    return { ...t, content: `[Brugeren indsendte selvrefleksionsskemaet "${emne}" — ${label}]` }
  })
}

// ─── Fallback ─────────────────────────────────────────────────────────────────

export function buildSingleTurnFallback(userText: string, lastTopic?: string): SingleTurnOutput {
  const CLOSING_WORDS = ["tak", "farvel", "bye", "hej hej", "det var alt", "vi ses"]
  const isClosing = CLOSING_WORDS.some((w) => userText.toLowerCase().trim().includes(w))

  if (isClosing) {
    return {
      is_history_query: false, mode_used: "closing",
      conversation_move: "close", investigation_focus: "none", relational_state: "gentle_close",
      topic: lastTopic, objective: undefined, acknowledgement: null,
      core_answer: "Selv tak.", next_step: null, signals: ["closing_fallback"],
      confidence: 0.9, assistant_message: "Selv tak.",
    }
  }

  return {
    is_history_query: false, mode_used: "info",
    conversation_move: "direct_answer", investigation_focus: "none", relational_state: "orienting",
    topic: lastTopic, objective: undefined, acknowledgement: null,
    core_answer: "Jeg kan godt hjælpe med det. Fortæl gerne mere om hvad der er på hjerte.",
    next_step: null, signals: ["llm_fallback"], confidence: 0.3,
    assistant_message: "Jeg kan godt hjælpe med det. Fortæl gerne mere om hvad der er på hjerte.",
  }
}

// ─── Hoved-funktion ───────────────────────────────────────────────────────────

export async function singleTurnCall(params: {
  llm: LlmClient
  transcript: TranscriptTurn[]
  userText: string
  lastTopic?: string
  arousalLevel: "low" | "elevated" | "high"
  assistantCount: number
  contextPackSystem?: string
  userProfileSystem?: string
  previousMode?: PromptMode
  previousRelationalState?: RelationalState
  policySignals?: { is_practical_request: boolean; is_closing: boolean; is_ready_signal?: boolean; is_child_context?: boolean; is_alcohol_context?: boolean }
  goalHypothesis?: string | null
  crisisDetected?: boolean
  rhetoricalInstruction?: string | null
  sessionBehaviorDirective?: string | null
  selvrefleksionContext?: string | null
  selvrefleksionSignal?: string | null
  selvrefleksionTurns?: number
  modelOverride?: string
}): Promise<SingleTurnOutput | null> {
  // Krise-override: returner hardcoded svar uden LLM-kald.
  // crisis_detected sættes i chat.ts og persisteres i meta på tværs af turns.
  if (params.crisisDetected) {
    const crisisMessage =
      "Det lyder som om du har det meget svært lige nu.\n\n" +
      "Det er vigtigt at du ikke står alene med de tanker. Ring til Livslinjen på 70 201 201 " +
      "(gratis, døgnet rundt), lægevagten på 1813, eller 112 hvis det er akut."
    return {
      is_history_query: false,
      mode_used: "info",
      conversation_move: "direct_answer",
      investigation_focus: "none",
      relational_state: "orienting",
      topic: params.lastTopic,
      objective: undefined,
      acknowledgement: null,
      core_answer: crisisMessage,
      next_step: null,
      signals: ["crisis_override"],
      confidence: 1.0,
      assistant_message: crisisMessage,
    }
  }

  const lastAssistantExcerpt = [...params.transcript]
    .reverse()
    .find((t) => t.role === "assistant")?.content

  // Detektér selvrefleksion-kontekst fra userText-præfiks (sendt stille fra Chatbot.tsx)
  let selvrefleksionCtx: string | undefined = params.selvrefleksionContext ?? undefined
  if (!selvrefleksionCtx && params.userText.startsWith("[SELVREFLEKSION_KONTEKST]:")) {
    selvrefleksionCtx = params.userText.replace("[SELVREFLEKSION_KONTEKST]: ", "").trim()
  }

  const systemPrompt = buildSystemPrompt({
    assistantCount: params.assistantCount,
    arousalLevel: params.arousalLevel,
    lastAssistantExcerpt,
    contextPackSystem: params.contextPackSystem,
    userProfileSystem: params.userProfileSystem,
    previousMode: params.previousMode,
    previousRelationalState: params.previousRelationalState,
    policySignals: params.policySignals,
    goalHypothesis: params.goalHypothesis,
    rhetoricalInstruction: params.rhetoricalInstruction,
    sessionBehaviorDirective: params.sessionBehaviorDirective,
    selvrefleksionContext: selvrefleksionCtx ?? null,
    selvrefleksionSignal: params.selvrefleksionSignal ?? null,
    selvrefleksionTurns: params.selvrefleksionTurns ?? 0,
  })

  // C: Dynamisk temperatur — reflection er mere kreativ, evidence/info mere præcis
  const temperature =
    params.arousalLevel === "high" ? 0.1 :
    params.previousMode === "reflection" ? 0.38 :
    params.previousMode === "evidence" ? 0.18 :
    params.previousMode === "info" ? 0.20 :
    0.25

  let raw: Record<string, unknown> | null = null
  try {
    raw = await params.llm.chatJson({
      model: params.modelOverride ?? process.env.HYPNO_MODEL ?? defaultModel(),
      temperature,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: systemPrompt },
        // Historik som separat besked. Den aktuelle brugerbesked lå tidligere som ét
        // felt i SAMME JSON-objekt som transcript — en kort streng foran et array på
        // flere tusinde tegn. Modellen ankrede på den sidste assistent-tur i arrayet
        // og svarede på den forrige brugerbesked i stedet for den aktuelle.
        // Nu står den aktuelle besked ALENE og SIDST, hvor recency-vægten er størst.
        {
          role: "user",
          content: JSON.stringify({
            historik: compactTranscriptForPrompt(params.transcript.slice(-8)),
            last_topic: params.lastTopic ?? "",
            policy_signals: params.policySignals ?? { is_practical_request: false, is_closing: false },
          }),
        },
        {
          role: "user",
          content: JSON.stringify({
            instruks:
              "Dette er brugerens AKTUELLE besked. Dit svar skal besvare DENNE besked. " +
              "Historikken ovenfor er kun baggrund — gentag den ikke og svar ikke på en tidligere besked.",
            user_input: params.userText,
          }),
        },
      ],
    })
  } catch (err) {
    console.error("[singleTurnCall] LLM-kald fejlede:", String(err))
    return null
  }

  if (!raw) {
    console.error("[singleTurnCall] LLM returnerede null")
    return null
  }

  const result = normalizeOutput(raw, params.userText, params.lastTopic)
  if (!result) {
    console.error("[singleTurnCall] Normalisering fejlede", JSON.stringify(raw).slice(0, 200))
    return null
  }

  return result
}
