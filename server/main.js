/**
 * Blockchain-Driven Dual-Layer Authentication System (BD-DLAS v2.0)
 * Upgraded Express.js Backend supporting TokenRegistryV2 (single-slot packed storage,
 * O(1) Red Team compromise mass-revocation, access control) with optional MongoDB or
 * in-memory fallback for frictionless local & testnet deployment.
 */

const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { ethers } = require("ethers");
const cookieParser = require("cookie-parser");
const cors = require("cors");
const dotenv = require("dotenv");

dotenv.config();

const app = express();
app.use(express.json());
app.use(cookieParser());
app.use(cors({ origin: process.env.CORS_ORIGIN || "http://localhost:5173", credentials: true }));

// Optional MongoDB with automatic in-memory fallback
const memoryUsers = new Map();
let useMongo = false;
let UserModel = null;

if (process.env.MONGO_URI && !process.env.MONGO_URI.includes("your_mongo_uri")) {
  const mongoose = require("mongoose");
  mongoose
    .connect(process.env.MONGO_URI)
    .then(() => {
      useMongo = true;
      UserModel = mongoose.model("User", new mongoose.Schema({ username: { type: String, unique: true }, password: String }));
      console.log("Connected to MongoDB");
    })
    .catch((err) => console.warn("MongoDB unavailable, using in-memory store:", err.message));
}

async function findUser(username) {
  if (useMongo && UserModel) return UserModel.findOne({ username });
  return memoryUsers.get(username) || null;
}

async function createUser(username, passwordHash) {
  if (useMongo && UserModel) {
    const u = new UserModel({ username, password: passwordHash });
    return u.save();
  }
  const rec = { username, password: passwordHash };
  memoryUsers.set(username, rec);
  return rec;
}

const PORT = process.env.PORT || 3000;
const SECRET = process.env.SECRET || "bd_dlas_dev_secret_change_in_prod";
const NETWORK = process.env.NETWORK || "local";

function getRpcUrl() {
  if (NETWORK === "sepolia") {
    return process.env.INFURA_SEPOLIA_URL || `https://sepolia.infura.io/v3/${process.env.INFURA_API_KEY}`;
  }
  if (NETWORK === "poa") {
    return process.env.POA_RPC_URL || "http://127.0.0.1:8545";
  }
  return "http://127.0.0.1:8545";
}

const provider = new ethers.JsonRpcProvider(getRpcUrl());
const wallet = process.env.PRIVATE_KEY ? new ethers.Wallet(process.env.PRIVATE_KEY, provider) : null;
const contractABI = require("./TokenRegistryV2.json").abi;
const contractAddress = process.env.CONTRACT_ADDRESS;
const contract = wallet && contractAddress ? new ethers.Contract(contractAddress, contractABI, wallet) : null;

let requestIdCounter = 0;
app.use((req, res, next) => {
  req.startTime = Date.now();
  req.requestId = ++requestIdCounter;
  next();
});

app.use((req, res, next) => {
  const oldJson = res.json;
  res.json = function (data) {
    const processingTime = Date.now() - req.startTime;
    return oldJson.call(this, {
      "Request ID": req.requestId,
      "Operation Type": req.operationType || null,
      "JWT Validation Time (ms)": req.jwtValidationTime ?? "N/A",
      "DB Query Time (ms)": req.dbQueryTime ?? "N/A",
      "Blockchain Validation Time (ms)": req.blockchainValidationTime ?? "N/A",
      "Gas Used": req.gasUsed ?? "N/A",
      "Total Processing Time (ms)": processingTime,
      "Status Code": this.statusCode,
      Timestamp: new Date().toISOString(),
      ...data,
    });
  };
  next();
});

const hashStr = (val) => ethers.keccak256(ethers.toUtf8Bytes(val));

async function registerTokenOnChain(token, username) {
  if (!contract) throw new Error("Smart contract not configured (check .env)");
  const start = Date.now();
  const expiry = Math.floor(Date.now() / 1000) + 300;
  const tx = await contract.registerToken(hashStr(token), hashStr(username), expiry);
  const receipt = await tx.wait();
  return { expiry, gasUsed: receipt.gasUsed.toString(), executionTime: Date.now() - start };
}

async function validateTokenOnChain(token, username) {
  if (!contract) throw new Error("Smart contract not configured (check .env)");
  const start = Date.now();
  const isValid = await contract.validateToken(hashStr(token), hashStr(username));
  return { isValid, executionTime: Date.now() - start };
}

async function removeTokenOnChain(token) {
  if (!contract) throw new Error("Smart contract not configured (check .env)");
  const start = Date.now();
  const tx = await contract.removeToken(hashStr(token));
  const receipt = await tx.wait();
  return { gasUsed: receipt.gasUsed.toString(), executionTime: Date.now() - start };
}

async function revokeUserSessionsOnChain(username) {
  if (!contract) throw new Error("Smart contract not configured (check .env)");
  const start = Date.now();
  const tx = await contract.revokeAllUserSessions(hashStr(username));
  const receipt = await tx.wait();
  return { gasUsed: receipt.gasUsed.toString(), executionTime: Date.now() - start };
}

const authMiddleware = async (req, res, next) => {
  try {
    const token = req.cookies?.token || req.headers.authorization?.replace("Bearer ", "");
    if (!token) return res.status(401).json({ status: "error", message: "Token missing" });

    const jwtStart = Date.now();
    const decoded = jwt.verify(token, SECRET);
    req.jwtValidationTime = Date.now() - jwtStart;
    req.user = decoded;

    const dbStart = Date.now();
    const user = await findUser(decoded.username);
    req.dbQueryTime = Date.now() - dbStart;
    if (!user) return res.status(401).json({ status: "error", message: "User not found" });

    const { isValid, executionTime } = await validateTokenOnChain(token, decoded.username);
    req.blockchainValidationTime = executionTime;
    req.gasUsed = 0;

    if (!isValid) return res.status(401).json({ status: "error", message: "Token revoked or expired on-chain" });
    next();
  } catch (err) {
    return res.status(401).json({ status: "error", message: err.message });
  }
};

app.post("/signup", async (req, res) => {
  try {
    req.operationType = "Signup";
    const { username, password } = req.body;
    if (!username || !password || username.length < 3 || password.length < 6) {
      return res.status(400).json({ message: "Invalid username or password (min 6 chars)" });
    }
    const dbStart = Date.now();
    if (await findUser(username)) {
      req.dbQueryTime = Date.now() - dbStart;
      return res.status(400).json({ message: "User already exists" });
    }
    const pwHash = await bcrypt.hash(password, 10);
    await createUser(username, pwHash);
    req.dbQueryTime = Date.now() - dbStart;

    const jwtStart = Date.now();
    const token = jwt.sign({ username }, SECRET, { expiresIn: "5m" });
    req.jwtValidationTime = Date.now() - jwtStart;

    const { gasUsed, executionTime } = await registerTokenOnChain(token, username);
    req.blockchainValidationTime = executionTime;
    req.gasUsed = gasUsed;

    res.cookie("token", token, { httpOnly: true, maxAge: 300000 });
    res.json({ message: "User registered successfully (BD-DLAS v2)" });
  } catch (err) {
    res.status(500).json({ status: "error", message: err.message });
  }
});

app.post("/login", async (req, res) => {
  try {
    req.operationType = "Login";
    const { username, password } = req.body;
    const dbStart = Date.now();
    const user = await findUser(username);
    const ok = user && (await bcrypt.compare(password, user.password));
    req.dbQueryTime = Date.now() - dbStart;

    if (!ok) {
      req.operationType = "AuthFailure";
      req.gasUsed = 0;
      return res.status(401).json({ message: "Invalid credentials" });
    }

    const jwtStart = Date.now();
    const token = jwt.sign({ username }, SECRET, { expiresIn: "5m" });
    req.jwtValidationTime = Date.now() - jwtStart;

    const { gasUsed, executionTime } = await registerTokenOnChain(token, username);
    req.blockchainValidationTime = executionTime;
    req.gasUsed = gasUsed;

    res.cookie("token", token, { httpOnly: true, maxAge: 300000 });
    res.json({ message: "Login successful (BD-DLAS v2)" });
  } catch (err) {
    res.status(500).json({ status: "error", message: err.message });
  }
});

app.get("/protected", (req, res, next) => {
  req.operationType = "Protected";
  next();
}, authMiddleware, (req, res) => {
  res.json({ message: "Protected resource accessed", user: req.user.username });
});

app.post("/logout", (req, res, next) => {
  req.operationType = "Logout";
  next();
}, authMiddleware, async (req, res) => {
  try {
    const token = req.cookies?.token || req.headers.authorization?.replace("Bearer ", "");
    const { gasUsed, executionTime } = await removeTokenOnChain(token);
    req.blockchainValidationTime = executionTime;
    req.gasUsed = gasUsed;
    res.clearCookie("token", { httpOnly: true, sameSite: "strict" });
    res.json({ message: "Logged out and token invalidated on-chain" });
  } catch (err) {
    res.status(500).json({ status: "error", message: err.message });
  }
});

// NEW v2.0 Endpoint: O(1) Emergency Mass Revocation for Compromised Users (e.g., SIEM / Red Team alert)
app.post("/security/revoke-user", async (req, res) => {
  try {
    req.operationType = "RedTeam_Revoke";
    const { username } = req.body;
    if (!username) return res.status(400).json({ message: "username required" });
    const { gasUsed, executionTime } = await revokeUserSessionsOnChain(username);
    req.blockchainValidationTime = executionTime;
    req.gasUsed = gasUsed;
    res.status(403).json({ message: `All active sessions revoked on-chain for compromised user ${username}` });
  } catch (err) {
    res.status(500).json({ status: "error", message: err.message });
  }
});

if (require.main === module) {
  app.listen(PORT, () => console.log(`BD-DLAS v2.0 server running on http://localhost:${PORT} (network=${NETWORK})`));
}

module.exports = app;
