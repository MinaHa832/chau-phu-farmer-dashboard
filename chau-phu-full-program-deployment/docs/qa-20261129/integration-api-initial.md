## Preview API pre-merge smoke (READ ONLY)
Target: https://chau-phu-farmer-dashboard-git-integration-mekong-final-mekong3.vercel.app
No private credentials used; this does not prove five-role authentication or DB persistence.

| Endpoint | Result | HTTP | Detail |
|---|---|---|---|
| session | UNVERIFIED | 401 | AUTH_OR_DEPLOYMENT_PROTECTION |
| mrc | UNVERIFIED | 401 | AUTH_OR_DEPLOYMENT_PROTECTION |
| history | UNVERIFIED | 401 | AUTH_OR_DEPLOYMENT_PROTECTION |
| weather | UNVERIFIED | 401 | AUTH_OR_DEPLOYMENT_PROTECTION |
| weather-history | UNVERIFIED | 401 | AUTH_OR_DEPLOYMENT_PROTECTION |

A non-PASS result blocks declaring API verification complete. This job never writes to Supabase or deploys to production.
