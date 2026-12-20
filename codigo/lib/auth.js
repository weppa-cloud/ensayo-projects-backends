import { betterAuth } from "better-auth";
import { verifyPassword } from "better-auth/crypto";
import bcrypt from "bcryptjs";
import { pool } from "./db.js";
import { inviteOnly } from "./invite.js";

export const auth = betterAuth({
  database: pool,
  databaseHooks: inviteOnly(pool),
  advanced: { ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] } },
  emailAndPassword: {
    enabled: true,
    password: {
      // Las cuentas traídas de Supabase guardan bcrypt; las nuevas, scrypt de Better Auth.
      verify: ({ hash, password }) =>
        hash.startsWith("$2") ? bcrypt.compare(password, hash) : verifyPassword({ hash, password }),
    },
  },
});
