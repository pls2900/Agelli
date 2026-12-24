# Agelli v0.6

Fællesskab, gårddrift og afsætning for små regenerative gårde. Første rigtige version, med database og betaling, **kun i Stripe testtilstand**.

**Hvad den kan**
- **Login** med magisk link på mail (Supabase Auth). Brugeren vælger rolle: gård, køkken eller fragtmand.
- **Gård**
  - opret gården og sæt udbetalinger op direkte i appen (Stripe embedded onboarding)
  - slå CSA til og opret andele med pris og antal pladser
  - se medlemmer og bestillinger
- **Offentlig CSA-side** på `/g/<gård>`. Medlemmer tilmelder sig og betaler med kort eller MobilePay via Stripe Checkout. Gården får beløbet minus platformens kommission.
- **Markedsplads:** køkkener slår ønsker op, gårde byder ind med mængde og pris, favoritgårde ser ønsket først og vælges først, og ønsket bliver med ét klik til en samlet ordre.
- **Fællesskab:** spørgsmål og svar med emner, søgning, "Hjælpsom"-stemmer og markering af løsningen, plus arrangementer med tilmelding og max deltagere.
- **Marker:** kort, mark-ID'er, blokke, normal/tunnel, dyrkningsplan, sædskifte pr. blok og høstregistrering.
- **Køkken:** opret en samlet bestilling fra flere gårde, vælg et fragtbud, få én faktura (Stripe Invoicing, 14 dages betaling), og bekræft leveringen.
- **Fragtmand:** byd på åbne leveringer og sæt udbetalinger op.
- **Afregning:** når køkkenet har bekræftet leveringen, overføres hver gårds andel og fragtmandens bud automatisk.

## Sådan hænger betalingerne sammen

```
Køkken ──faktura──▶ Agelli (platform) ──overførsel──▶ Gård A   (varer − kommission)
                                      ├─overførsel──▶ Gård B   (varer − kommission)
                                      └─overførsel──▶ Fragtmand (fuldt bud)
CSA-medlem ──Checkout──▶ Agelli ──overførsel──▶ Gård (pris − kommission)
```

Teknisk bruger den Stripe Connect med **Accounts v2**: gårde og fragtmænd er `recipient`-konti med `stripe_balance.stripe_transfers`. Pengene flyttes med **Separate Charges and Transfers** og `source_transaction`. Kommissionen (`PLATFORM_FEE_BPS`, standard 10 %) tages ved at overføre mindre.

Sikkerhed:
- Alle Stripe-kald bruger idempotency-nøgler.
- Alle statusskift er compare-and-set.
- Webhooks verificeres med signatur, de-dupliceres og henter altid objektet frisk fra Stripe.
- Hemmelige nøgler ligger kun i servermiljøet.

## Opsætning (én gang)

### 1. Supabase
1. Åbn **SQL Editor** i Supabase-projektet.
2. Kør filerne i `supabase/migrations/` én ad gangen i nummerorden (0001, 0002, …). Kør hver fil kun én gang.
3. Under **Authentication → URL Configuration** sætter du *Site URL* til din Netlify-adresse og tilføjer `https://<din-side>/auth/callback` under *Redirect URLs*.

### 2. Stripe (testtilstand)
1. Slå **Connect** til: Dashboard → Connect → Get started. Vælg *Marketplace*.
2. **Platform profile → Loss liability:** acceptér, at platformen bærer tab. Det kræves, fordi `losses_collector = application`.
3. **Settings → Payment methods:** slå MobilePay og kort til.
4. **Developers → Webhooks → Add endpoint:**
   - URL: `https://<din-side>/api/webhooks/stripe`
   - Hændelser:
     - `checkout.session.completed`
     - `checkout.session.async_payment_succeeded`
     - `checkout.session.expired`
     - `invoice.paid`
5. **Settings → Branding:** logo og farver til fakturaer og Checkout.

### 3. Netlify
Importér GitHub-repoet (*Add new site → Import from Git*), og sæt disse under **Site configuration → Environment variables**. Indsæt dem dér, aldrig i kode eller chat.

| Variabel | Hvor finder du den |
|---|---|
| `NEXT_PUBLIC_SITE_URL` | din Netlify-adresse, fx `https://agelli.netlify.app` |
| `NEXT_PUBLIC_SUPABASE_URL` | Supabase → Project Settings → API |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase → Project Settings → API (anon / publishable) |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Project Settings → API (service_role / secret). **Hemmelig** |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | Stripe → Developers → API keys (`pk_test_…`) |
| `STRIPE_SECRET_KEY` | Stripe → Developers → API keys (`sk_test_…`). **Hemmelig** |
| `STRIPE_WEBHOOK_SECRET` | Stripe → webhook-endpointet → Signing secret (`whsec_…`). **Hemmelig** |
| `PLATFORM_FEE_BPS` | `1000` (= 10 %) |

Appen nægter at starte med live-nøgler. Det er bevidst.

## Prøv det af
Brug tre forskellige mailadresser (fx `dig+gaard@…`, `dig+koekken@…`, `dig+fragt@…`).

1. **Gård:**
   - opret gården og klik *Opsæt udbetalinger*
   - i testtilstand kan du bruge Stripes testdata: telefon `000 000 0000`, SMS-kode `000000`, testkontonummer
   - slå CSA til, opret en andel og åbn `/g/<gård>`
2. **CSA-medlem:** tilmeld dig og betal med testkortet `4242 4242 4242 4242`. Medlemmet står derefter som *Udbetalt* hos gården.
3. **Fragtmand:** opret profil og sæt udbetalinger op.
4. **Køkken:** opret en bestilling med varer fra gården.
5. **Fragtmand:** afgiv bud.
6. **Køkken:**
   - vælg buddet, send faktura og betal den med testkort
   - klik *Bekræft levering*, så overføres pengene

## Udvikling
```
npm install
cp .env.example .env.local   # udfyld med TEST-nøgler
npm run dev
npm test                     # betalingslogik med Stripe-attrap
```

## Ikke med endnu (bevidst)
- **Moms og Stripe Tax:** hvem der er sælger (gården eller platformen) skal afklares med revisor, før Tax slås til.
- **CSA i to rater og Pro-abonnement for gårde:** kommer med Billing.
- **NemHandel-fakturaer til kommuner.**
- **Engelsk og spansk.**
- **Refusioner og tvister i appen.** Håndteres i Stripe Dashboard i testfasen.
- **Live-betalinger:** kræver ApS/CVR og en gennemgang af kode og vilkår.
