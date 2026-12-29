// Sends through any SMTP account; the defaults suit Gmail with an app password.
import { createTransport } from "nodemailer";

export const mailReady = () => !!(process.env.SMTP_USER && process.env.SMTP_PASS);

export async function sendMail(to: string, subject: string, text: string) {
  const host = process.env.SMTP_HOST || "smtp.gmail.com";
  const port = Number(process.env.SMTP_PORT) || 465;
  const transport = createTransport({
    host,
    port,
    secure: port === 465,
    requireTLS: host !== "127.0.0.1", // never send the password in the clear, except to a test server
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 8000,
    socketTimeout: 8000,
  });
  await transport.sendMail({ from: `Macros <${process.env.SMTP_USER}>`, to, subject, text });
}
