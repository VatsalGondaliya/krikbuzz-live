import bcrypt from "bcryptjs";
import { Match } from "../models/match.model.js";
import { User } from "../models/user.model.js";
import { config } from "../utils/config.js";

export const DEMO_TEAMS = {
  home: {
    code: "IND",
    name: "India",
    players: [
      "R. Sharma",
      "Y. Jaiswal",
      "V. Kohli",
      "S. Yadav",
      "R. Pant",
      "H. Pandya",
      "R. Jadeja",
      "A. Patel",
      "J. Bumrah",
      "M. Siraj",
      "A. Singh",
    ],
    bowlers: ["J. Bumrah", "M. Siraj", "A. Singh", "H. Pandya", "R. Jadeja", "A. Patel"],
  },
  away: {
    code: "AUS",
    name: "Australia",
    players: [
      "T. Head",
      "M. Marsh",
      "D. Warner",
      "G. Maxwell",
      "M. Stoinis",
      "T. David",
      "M. Wade",
      "P. Cummins",
      "M. Starc",
      "A. Zampa",
      "J. Hazlewood",
    ],
    bowlers: ["M. Starc", "J. Hazlewood", "P. Cummins", "A. Zampa", "G. Maxwell", "M. Stoinis"],
  },
};

export async function seedAdminUser() {
  const existing = await User.findOne({ email: config.adminEmail });
  if (existing) {
    if (existing.role !== "admin") {
      existing.role = "admin";
      await existing.save();
    }
    return existing;
  }

  const passwordHash = await bcrypt.hash(config.adminPassword, 10);
  const admin = await User.create({
    name: config.adminName,
    email: config.adminEmail,
    passwordHash,
    role: "admin",
  });
  console.log(`[seed] Created admin user: ${admin.email}`);
  return admin;
}

export async function seedDemoMatch() {
  const existing = await Match.findOne({ matchId: "demo" });
  if (existing) {
    return existing;
  }

  const match = await Match.create({
    matchId: "demo",
    title: "IND vs AUS — Live T20",
    teams: DEMO_TEAMS,
    formatOvers: 20,
    status: "live",
    loopCount: 1,
    innings: 1,
    currentOver: 0,
    legalBallsInOver: 0,
    totalLegalBalls: 0,
    runs: 0,
    wickets: 0,
    target: null,
    lastSeq: 0,
    battingTeam: DEMO_TEAMS.home.code,
    bowlingTeam: DEMO_TEAMS.away.code,
    striker: DEMO_TEAMS.home.players[0],
    nonStriker: DEMO_TEAMS.home.players[1],
    bowler: DEMO_TEAMS.away.bowlers[0],
    previousBowler: "",
    fallenBatters: [],
    nextBatterIndex: 2,
    simulatorRunning: true,
    simIntervalMs: config.simIntervalMs,
  });

  console.log("[seed] Created always-live demo match (matchId: demo)");
  return match;
}
