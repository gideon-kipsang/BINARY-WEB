require("dotenv").config();
const express = require("express");
const session = require("express-session");
const SQLiteStore = require("connect-sqlite3")(session);
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const helmet = require("helmet");
const rateLimit = require("express-rate-limit");
const crypto = require("crypto");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const isProd = process.env.NODE_ENV === "production";
if (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32) {
  throw new Error("Set SESSION_SECRET to a random value of at least 32 characters.");
}
if (isProd && (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 16)) {
  throw new Error("Set a strong ADMIN_PASSWORD (at least 16 characters) before production.");
}

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, "data");
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(path.join(DATA_DIR, "binary-web.sqlite"));
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");
db.exec(`
CREATE TABLE IF NOT EXISTS users (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 email TEXT NOT NULL UNIQUE COLLATE NOCASE,
 password_hash TEXT NOT NULL,
 role TEXT NOT NULL DEFAULT 'customer' CHECK(role IN ('customer','staff','admin')),
 balance_cents INTEGER NOT NULL DEFAULT 100000 CHECK(balance_cents >= 0),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS demo_trades (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 user_id INTEGER NOT NULL REFERENCES users(id),
 product TEXT NOT NULL CHECK(product IN ('even_odd','over_under','market_direction')),
 choice TEXT NOT NULL,
 stake_cents INTEGER NOT NULL CHECK(stake_cents > 0),
 multiplier REAL NOT NULL,
 outcome TEXT NOT NULL CHECK(outcome IN ('won','lost')),
 payout_cents INTEGER NOT NULL,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
`);

app.disable("x-powered-by");
if (isProd) app.set("trust proxy", 1);
app.use(helmet({ contentSecurityPolicy: {
  directives: {
    defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"],
    imgSrc: ["'self'", "data:"], connectSrc: ["'self'"], objectSrc: ["'none'"],
    frameAncestors: ["'none'"], upgradeInsecureRequests: isProd ? [] : null
  }
}}));
app.use(express.json({limit:"20kb"}));
app.use(session({
  store: new SQLiteStore({ db: "sessions.sqlite", dir: DATA_DIR }),
  name: "binaryweb.sid",
  secret: process.env.SESSION_SECRET,
  resave: false, saveUninitialized: false,
  cookie: { httpOnly:true, sameSite:"strict", secure:isProd, maxAge: 1000*60*60*8 }
}));

const authLimiter = rateLimit({windowMs:15*60*1000, limit:10, standardHeaders:true, legacyHeaders:false});
const tradeLimiter = rateLimit({windowMs:60*1000, limit:20, standardHeaders:true, legacyHeaders:false});
const fail = (res, code, message) => res.status(code).json({error:message});
function csrfToken(req) {
  if (!req.session.csrf) req.session.csrf = crypto.randomBytes(32).toString("hex");
  return req.session.csrf;
}
function csrf(req,res,next) {
  const token = req.get("x-csrf-token") || "";
  const expected = req.session.csrf || "";
  if (!token || token.length !== expected.length ||
      !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(expected))) {
    return fail(res,403,"Security token invalid. Refresh and try again.");
  }
  next();
}
function requireUser(req,res,next) {
  if (!req.session.user) return fail(res,401,"Please sign in.");
  next();
}
function requireStaff(req,res,next) {
  if (!req.session.user || !["admin","staff"].includes(req.session.user.role)) return fail(res,403,"Staff access required.");
  next();
}
function publicUser(u) {
  return {id:u.id,email:u.email,role:u.role,balance_usd:(u.balance_cents/100).toFixed(2)};
}
const getUser = db.prepare("SELECT * FROM users WHERE id=?");
const insertUser = db.prepare("INSERT INTO users(email,password_hash,role,balance_cents) VALUES(?,?,?,100000)");

async function seedAdmin() {
  const email = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD || "";
  if (!email || !password) return;
  const existing = db.prepare("SELECT id FROM users WHERE email=?").get(email);
  if (!existing) {
    const hash = await bcrypt.hash(password, 12);
    insertUser.run(email, hash, "admin");
    console.log("Initial admin account created from environment configuration.");
  }
}

app.get("/api/csrf", (req,res) => res.json({csrfToken:csrfToken(req)}));
app.post("/api/register", authLimiter, csrf, async (req,res) => {
  const email = String(req.body.email || "").trim().toLowerCase();
  const password = String(req.body.password || "");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length>254)
    return fail(res,400,"Enter a valid email address.");
  if (password.length < 12 || password.length > 200)
    return fail(res,400,"Password must be 12–200 characters.");
  try {
    const hash = await bcrypt.hash(password,12);
    const info = insertUser.run(email,hash,"customer");
    req.session.regenerate(err => {
      if (err) return fail(res,500,"Could not start account session.");
      req.session.user = {id:Number(info.lastInsertRowid),email,role:"customer"};
      req.session.csrf = crypto.randomBytes(32).toString("hex");
      res.status(201).json({user:publicUser(getUser.get(info.lastInsertRowid)),csrfToken:req.session.csrf});
    });
  } catch(e) {
    if (String(e.code)==="SQLITE_CONSTRAINT_UNIQUE") return fail(res,409,"An account with that email already exists.");
    return fail(res,500,"Registration failed.");
  }
});
app.post("/api/login", authLimiter, csrf, async (req,res) => {
  const email=String(req.body.email||"").trim().toLowerCase();
  const password=String(req.body.password||"");
  const user=db.prepare("SELECT * FROM users WHERE email=?").get(email);
  const ok=user && await bcrypt.compare(password,user.password_hash);
  if (!ok) return fail(res,401,"Email or password is incorrect.");
  req.session.regenerate(err=>{
    if(err) return fail(res,500,"Could not start session.");
    req.session.user={id:user.id,email:user.email,role:user.role};
    req.session.csrf=crypto.randomBytes(32).toString("hex");
    res.json({user:publicUser(user),csrfToken:req.session.csrf});
  });
});
app.post("/api/logout", requireUser, csrf, (req,res)=>req.session.destroy(()=>res.clearCookie("binaryweb.sid").json({ok:true})));
app.get("/api/me", requireUser, (req,res)=>{
  const u=getUser.get(req.session.user.id);
  if(!u) return fail(res,401,"Account not found.");
  res.json({user:publicUser(u),csrfToken:csrfToken(req)});
});
app.get("/api/trades", requireUser, (req,res)=>{
  const rows=db.prepare("SELECT id,product,choice,stake_cents,multiplier,outcome,payout_cents,created_at FROM demo_trades WHERE user_id=? ORDER BY id DESC LIMIT 50").all(req.session.user.id);
  res.json({trades:rows.map(t=>({...t,stake_usd:(t.stake_cents/100).toFixed(2),payout_usd:(t.payout_cents/100).toFixed(2)}))});
});
app.post("/api/demo-trade", requireUser, tradeLimiter, csrf, (req,res)=>{
  const {product,choice}=req.body;
  const stake=Number(req.body.stake_usd), multiplier=Number(req.body.multiplier);
  const allowed={even_odd:["Even","Odd"],over_under:["Over","Under"],market_direction:["Up","Down"]};
  if(!allowed[product] || !allowed[product].includes(choice)) return fail(res,400,"Invalid demo product or choice.");
  if(!Number.isFinite(stake)||stake<1||stake>1000) return fail(res,400,"Stake must be between $1 and $1,000.");
  if(![1.5,2,3].includes(multiplier)) return fail(res,400,"Unsupported demo multiplier.");
  const stakeCents=Math.round(stake*100);
  const transact=db.transaction(()=>{
    const user=getUser.get(req.session.user.id);
    if(!user || user.balance_cents<stakeCents) throw new Error("INSUFFICIENT");
    const win=Math.random()<0.5;
    const payout=win?Math.round(stakeCents*multiplier):0;
    db.prepare("UPDATE users SET balance_cents=balance_cents-?+? WHERE id=?").run(stakeCents,payout,user.id);
    db.prepare("INSERT INTO demo_trades(user_id,product,choice,stake_cents,multiplier,outcome,payout_cents) VALUES(?,?,?,?,?,?,?)")
      .run(user.id,product,choice,stakeCents,multiplier,win?"won":"lost",payout);
    return getUser.get(user.id);
  });
  try {
    const updated=transact();
    res.json({user:publicUser(updated),notice:"Practice result is randomly simulated. This is not a market execution."});
  } catch(e) {
    if(e.message==="INSUFFICIENT") return fail(res,400,"Insufficient virtual balance.");
    return fail(res,500,"Could not process demo trade.");
  }
});
app.get("/api/admin/users", requireStaff, (req,res)=>{
  const users=db.prepare("SELECT id,email,role,balance_cents,created_at FROM users ORDER BY id DESC LIMIT 200").all();
  res.json({users:users.map(publicUser)});
});
app.get("/api/health", (req,res)=>res.json({status:"ok",mode:"demo-only"}));
app.use(express.static(path.join(__dirname,"public")));
app.use((req,res)=>fail(res,404,"Not found."));
seedAdmin().then(()=>app.listen(PORT,()=>console.log(`BINARY/WEB demo server listening on http://localhost:${PORT}`)));
