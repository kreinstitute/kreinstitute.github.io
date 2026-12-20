# R-ONE statistics API

The Vercel serverless route `/api/reb-statistics` proxies the Korea Real Estate Board (R-ONE) Open API. The API key is read only on the server from the Vercel environment variable `REB_API_KEY`; never expose it in browser code.

## Routes

- `GET /api/reb-statistics?service=tables` — statistical table catalogue.
- `GET /api/reb-statistics?service=items&STATBL_ID=<table-id>` — table metadata/items.
- `GET /api/reb-statistics?service=data&STATBL_ID=<table-id>&DTACYCLE_CD=<cycle>&...` — time-series data.

Common pagination: `pIndex` (default 1) and `pSize` (default 100, max 1000). Supported table-specific parameters are `STATBL_ID`, `DTACYCLE_CD`, `WRTTIME_IDTFR_ID`, `GRP_ID`, `CLS_ID`, `ITM_ID`, `START_WRTTIME`, `END_WRTTIME`, `ITM_TAG`, `GRP_TAG`, `CLS_TAG`, `GRP_NM`, `CLS_NM`, and `ITM_NM`.

Example:

```text
/api/reb-statistics?service=data&STATBL_ID=A_2024_00903&DTACYCLE_CD=MM&CLS_ID=500001&ITM_ID=100001&START_WRTTIME=2025
```

The table, classification, and item identifiers must be taken from the live R-ONE catalogue/item responses. Do not assume that classification IDs are shared between statistical tables. For time-series requests, specify `ITM_ID` to avoid mixing different measures.

The response includes a normalized `rows` array when the upstream JSON has the documented `{ ServiceName: [{ head: [...] }, { row: [...] }] }` shape, and also retains the service payload under `raw` for schema inspection and future normalization.

## Source and constraints

Official developer guide: https://www.reb.or.kr/r-one/portal/openapi/openApiDevPage.do

R-ONE states that the API does not support browser CORS/JSONP; requests must be made server-side. The proxy therefore keeps the key out of the static GitHub Pages frontend. It allows only GET/OPTIONS, validates service names and query parameter names, and applies a six-hour shared cache.

## Deployment / validation

Vercel project environment must contain `REB_API_KEY` in Production (confirmed present during setup). After deploying this route, verify the catalogue route first, then inspect actual table/item metadata before adding any table-specific chart to the public UI. A successful deployment alone does not prove that the key is authorized or that table identifiers are current.
