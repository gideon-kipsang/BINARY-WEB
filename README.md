# BINARY/WEB — Railway demo starter

This is a demo-only trading practice app. Prices and trade outcomes are simulated. It does not connect to a broker, exchange, payment provider, M-Pesa, or real-money account.

## Railway deployment
1. Upload the contents of this project to the root of your GitHub repository (keep `server.js`, `package.json`, and the `public` folder).
2. In Railway, deploy the GitHub repository.
3. Set build command to `npm install` and start command to `npm start` (or let Railway detect `package.json`).
4. Add a persistent volume mounted at `/app/data`.
5. Set variables: `NODE_ENV=production`, `DATA_DIR=/app/data`, `SESSION_SECRET` (random secret at least 32 characters), `ADMIN_EMAIL`, and `ADMIN_PASSWORD` (strong unique values).
6. Generate a public domain and test `/api/health`.

The app uses virtual USD only. Do not enter payment-card, bank, or M-Pesa details. Obtain appropriate legal and security reviews before considering any real-money service.
