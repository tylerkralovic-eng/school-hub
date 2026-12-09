import "server-only";
import nodemailer from "nodemailer";
import { env, features } from "@/lib/env";

/** Sends a transactional email if SMTP is configured. Returns false if not sent. */
export async function sendEmail(to: string, subject: string, text: string, html?: string, extra?: { icalEvent?: { method: "REQUEST" | "PUBLISH"; content: string; filename?: string }; replyTo?: string }): Promise<boolean> {
  if (!features.email()) return false;
  try {
    const transport = nodemailer.createTransport(env.smtpUrl()!);
    await transport.sendMail({ from: env.emailFrom(), to, subject, text, html, replyTo: extra?.replyTo, icalEvent: extra?.icalEvent ? { method: extra.icalEvent.method.toLowerCase(), content: extra.icalEvent.content, filename: extra.icalEvent.filename ?? "invite.ics" } : undefined });
    return true;
  } catch (e) {
    console.error("email send failed", e);
    return false;
  }
}

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

/** The bare address from EMAIL_FROM ("Involved <hi@x.com>" → "hi@x.com"). */
export function fromAddress(): string {
  const f = env.emailFrom();
  return f.match(/<([^>]+)>/)?.[1] ?? f;
}
