# BINARY/WEB v4 — Railway deployment starter

This package is prepared for a Railway test deployment with persistent SQLite storage.

## Before deployment
- This remains a demo-only prototype.
- Do not accept deposits or real-money trades.
- The chart is illustrative; practice trade outcomes are random.
- Obtain Kenyan legal classification/licensing advice before any regulated product is offered.

## GitHub + Railway deployment
1. Upload the contents of this folder to a private GitHub repository.
2. In Railway, create a project and deploy from that GitHub repository.
3. Add a persistent volume to the application service and mount it at `/app/data`.
4. Set these Railway variables:
   - `NODE_ENV=production`
   - `DATA_DIR=/app/data`
   - `SESSION_SECRET` = a unique random secret of 32+ characters
   - `ADMIN_EMAIL` = your own admin email
   - `ADMIN_PASSWORD` = a unique password of 16+ characters
5. Build command: `npm install`
6. Start command: `npm start`
7. Generate a Railway public domain and test `/api/health`.
8. Register a normal test account, sign in, place a demo trade, sign out and back in, then confirm the account balance and history persist.

## Important storage note
The SQLite database and session database are written to `DATA_DIR`. The Railway volume must be mounted at exactly `/app/data` so both survive redeployments.

## Production hardening still required
This is not production-ready for public financial services. Before real customer use:
- Move from SQLite to a managed production database such as PostgreSQL and implement tested migrations/backups.
- Add email verification, password reset, MFA, stronger admin provisioning and audit trails.
- Review session storage and security settings; configure monitoring, alerts and restore tests.
- Complete independent security testing and Kenyan legal/regulatory classification and licensing.
- Integrate only approved market-data/broker/payment providers after legal approval.
- Add KYC/AML, privacy notices, data retention and incident response processes.

Never commit `.env`, passwords, private keys, or payment credentials to GitHub.
