# KREI MARKET INSIGHT — first release

This release adds a bilingual public dashboard and a server-side proxy for the Ministry of Land, Infrastructure and Transport apartment sale transaction API.

## Enable live data
1. Apply for the service named 국토교통부_아파트 매매 실거래가 자료 at https://www.data.go.kr/data/15126469/openapi.do
2. In the Vercel project serving krei-subscription-insight.vercel.app, add an environment variable:
   - Name: MOLIT_SERVICE_KEY
   - Value: the decoded service key issued by data.go.kr
3. Redeploy the Vercel project.

The dashboard requests /api/market-insight with a 5-digit district code and a 6, 12 or 24 complete-month period. The key remains on the server and is never sent to the browser.

## First-release coverage
The region picker starts with Seoul districts and selected major cities in the 수도권 and other metropolitan areas. Expand and maintain the district-code master from an authoritative legal-dong code source before describing the selector as exhaustive nationwide coverage.

## Methodology
- Transaction counts are grouped by contract month from reported apartment sale transactions.
- The price indicator is the monthly median of deal amount (만원) divided by exclusive floor area (㎡). It is not an official price index.
- Canceled transactions are excluded when the source marks a cancellation.
- Past figures can change because of delayed reporting, cancellation or correction.
- Korea Real Estate Board R-ONE statistics use different collection and publication criteria. Keep those series distinct.

## Next release
Add complete regional coverage from official district codes, Korea Real Estate Board official sale/rent price indices, unsold inventory, move-in supply and regional comparison.
