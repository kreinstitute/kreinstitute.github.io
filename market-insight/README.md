# KREI MARKET INSIGHT — first release

This release adds a bilingual public dashboard and a server-side proxy for the Ministry of Land, Infrastructure and Transport apartment sale transaction API.

## Enable live data
1. Apply for the service named 국토교통부_아파트 매매 실거래가 자료 at https://www.data.go.kr/data/15126469/openapi.do
2. In the Vercel project serving krei-subscription-insight.vercel.app, add an environment variable:
   - Name: MOLIT_SERVICE_KEY
   - Value: the decoded service key issued by data.go.kr
3. Redeploy the Vercel project.

The dashboard requests `/api/market-insight` with a 5-digit district code, a 6, 12 or 24 complete-month period, and `market=sale`, `market=sale-detail`, or `market=rent`. The keys remain on the server and are never sent to the browser. The detailed-sale mode returns monthly aggregates plus up to 300 recent transaction rows. Redeploy Vercel after changing environment variables or code.

## First-release coverage
The region picker starts with Seoul districts and selected major cities in the 수도권 and other metropolitan areas. Expand and maintain the district-code master from an authoritative legal-dong code source before describing the selector as exhaustive nationwide coverage.

## Methodology
- The displayed transaction count is a KREI-derived count of MOLIT apartment sale records grouped by contract month. It is not the Korea Real Estate Board's nationally approved monthly transaction-volume statistic, which is based on report date and published at month-end. The two series must not be mixed without clearly stating their different collection rules.
- The price indicator is the monthly median of deal amount (만원) divided by exclusive floor area (㎡). It is not an official price index.
- Canceled transactions are excluded when the source marks a cancellation.
- Past figures can change because of delayed reporting, cancellation or correction.
- Korea Real Estate Board R-ONE statistics use different collection and publication criteria. Keep those series distinct.

## Next release
Add complete regional coverage from official district codes, Korea Real Estate Board official sale/rent price indices, unsold inventory, move-in supply and regional comparison.
\n\n## MOLIT transaction API modes\n\n- Sale (`market=sale`): monthly contract counts and median reported amount per exclusive square metre.\n- Detailed sale (`market=sale-detail`): uses the detailed endpoint and also returns up to 300 recent transaction rows with complex name, contract date, reported amount, exclusive area, floor and neighbourhood fields.\n- Rental (`market=rent`): monthly jeonse/monthly-rent contract counts, median deposit and median monthly rent. A zero monthly-rent amount is classified as jeonse; a positive amount as monthly rent. This is a simple analytical classification, not a legal determination of contract type.\n- These derived measures are not official price indices. Rental records may include both new and renewed contracts, and past values may change.\n

## Area-wide aggregation

The market dashboard supports `lawdCodes` (comma-separated 5-digit district codes, up to 60) in addition to a single `lawdCode`. The Korean and English region selectors provide **All cities/counties** at the province level and **All districts** at the city level. The API combines transaction records across selected codes before calculating monthly totals and medians, rather than averaging district-level medians. Multi-area requests can take longer; the Vercel function is configured for a 60-second maximum duration.
