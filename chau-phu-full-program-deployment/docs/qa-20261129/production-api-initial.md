## Preview API pre-merge smoke (READ ONLY)
Target: https://chau-phu-farmer-dashboard.vercel.app
No private credentials used; this does not prove five-role authentication or DB persistence.

| Endpoint | Result | HTTP | Detail |
|---|---|---|---|
| session | PASS | 200 | records schema valid |
| mrc | PASS | 200 | records 3 |
| history | PASS | 200 | records 4644 |
| weather | PASS | 200 | records schema valid |
| weather-history | PASS | 200 | records 168 |

A non-PASS result blocks declaring API verification complete. This job never writes to Supabase or deploys to production.
