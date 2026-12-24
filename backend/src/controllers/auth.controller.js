import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { z } from "zod";
import { User } from "../models/user.model.js";
import { config } from "../utils/config.js";

const signupSchema = z.object({
  email: z.string().trim().email("Valid email is required").toLowerCase(),
  password: z.string().min(6, "Password must be at least 6 characters").max(100),
  name: z.string().trim().min(2, "Name must be at least 2 characters").max(80),
});

const loginSchema = z.object({
  email: z.string().trim().email("Valid email is required").toLowerCase(),
  password: z.string().min(1, "Password is required"),
});

function signToken(user) {
  return jwt.sign(
    {
      sub: user._id.toString(),
      role: user.role,
      name: user.name,
    },
    config.jwtSecret,
    { expiresIn: config.jwtExpiresIn }
  );
}

export async function signup(req, res, next) {
  try {
    const { email, password, name } = signupSchema.parse(req.body);

    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(409).json({ error: "Email is already registered" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    // Security: always enforce "fan" role on public signup
    const user = await User.create({
      email,
      name,
      passwordHash,
      role: "fan",
    });

    const token = signToken(user);
    return res.status(201).json({
      token,
      user: user.toSafeObject(),
    });
  } catch (err) {
    next(err);
  }
}

export async function login(req, res, next) {
  try {
    const { email, password } = loginSchema.parse(req.body);

    const user = await User.findOne({ email }).select("+passwordHash");
    if (!user) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    const token = signToken(user);
    return res.status(200).json({
      token,
      user: user.toSafeObject(),
    });
  } catch (err) {
    next(err);
  }
}

export async function me(req, res) {
  return res.status(200).json({
    user: req.user.toSafeObject(),
  });
}
