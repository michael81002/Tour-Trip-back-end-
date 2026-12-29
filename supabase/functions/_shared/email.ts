type EmailInput = {
  recipient: string;
  subject: string;
  html: string;
  template: string;
};

export async function sendEmail(
  serviceClient: { from: (table: string) => any },
  input: EmailInput,
): Promise<void> {
  if (Deno.env.get("MOCK_RESEND") === "true") {
    await serviceClient.from("email_log").insert({
      recipient: input.recipient,
      template: input.template,
      status: "Mock Sent",
      attempts: 1,
      last_error: null,
    });
    return;
  }

  const apiKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("EMAIL_FROM");

  if (!apiKey || !from) {
    await serviceClient.from("email_log").insert({
      recipient: input.recipient,
      template: input.template,
      status: "Failed",
      attempts: 1,
      last_error: "Email provider is not configured",
    });
    return;
  }

  let status = "Sent";
  let lastError: string | null = null;
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [input.recipient],
        subject: input.subject,
        html: input.html,
      }),
    });
    if (!response.ok) {
      status = "Failed";
      lastError = `Resend returned ${response.status}`;
    }
  } catch (error) {
    status = "Failed";
    lastError = error instanceof Error ? error.message : "Email send failed";
  }

  await serviceClient.from("email_log").insert({
    recipient: input.recipient,
    template: input.template,
    status,
    attempts: 1,
    last_error: lastError,
  });
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
