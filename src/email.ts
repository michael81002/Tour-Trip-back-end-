import { createDocument } from "./store.js";

interface OutgoingEmail {
  recipient: string;
  subject: string;
  html: string;
  template: string;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;",
  })[char]!);
}

export async function sendEmail(email: OutgoingEmail): Promise<void> {
  if (process.env.MOCK_RESEND !== "false") {
    await createDocument("emailLog", {
      recipient: email.recipient,
      template: email.template,
      status: "Mock Sent",
      attempts: 0,
      lastError: null,
    });
    return;
  }
  if (!process.env.RESEND_API_KEY || !process.env.EMAIL_FROM) {
    await createDocument("emailLog", {
      recipient: email.recipient,
      template: email.template,
      status: "Disabled",
      attempts: 0,
      lastError: "Resend is not configured",
    });
    return;
  }

  let status = "Failed";
  let lastError: string | null = null;
  let attempts = 0;
  for (let attempt = 1; attempt <= 3; attempt++) {
    attempts = attempt;
    try {
      const result = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: process.env.EMAIL_FROM,
          to: [email.recipient],
          subject: email.subject,
          html: email.html,
        }),
      });
      if (result.ok) {
        status = "Sent";
        lastError = null;
        break;
      }
      lastError = `Resend returned ${result.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : "Email send failed";
    }
    if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 250));
  }
  await createDocument("emailLog", {
    recipient: email.recipient,
    template: email.template,
    status,
    attempts,
    lastError,
  });
}

export function safeHtml(value: string): string {
  return escapeHtml(value);
}
