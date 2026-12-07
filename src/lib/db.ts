import mysql from "mysql2/promise";

const useSsl = (process.env.DB_SSL || "").toLowerCase() === "true";

const pool = mysql.createPool({
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT || 3306),
  database: process.env.DB_NAME || "zap_ai",
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  ...(useSsl
    ? {
        ssl: {
          minVersion: "TLSv1.2",
          rejectUnauthorized:
            (process.env.DB_SSL_REJECT_UNAUTHORIZED || "true").toLowerCase() !== "false",
        },
      }
    : {}),
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
});

export default pool;
