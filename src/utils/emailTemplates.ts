export const LETCHAT_CONFIRM_EMAIL_SUBJECT = 'LetChat FLOW - Your 6-Digit Verification Code';
export const LETCHAT_LOGIN_CODE_SUBJECT = 'LetChat FLOW - Your 6-Digit Sign-In Code';

export const RESEND_SMTP_SETTINGS = {
  host: 'smtp.resend.com',
  port: 465,
  secure: true,
  username: 'resend',
  minimumIntervalSeconds: 0,
} as const;

function escapeHtmlText(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export interface VerificationCodeEmailOptions {
  headline?: string;
  description?: string;
  badgeText?: string;
  footerNote?: string;
}

/**
 * Generates the LetChat FLOW 6-digit verification code email HTML (no confirmation links).
 * Defaults to Supabase Auth's `{{ .Token }}` variable so it can also be copied directly
 * into Supabase Dashboard -> Auth -> Email Templates (Confirm signup & Magic Link).
 */
export function buildVerificationCodeEmailHtml(
  code = '{{ .Token }}',
  options?: VerificationCodeEmailOptions
): string {
  const safeCode = code === '{{ .Token }}' ? '{{ .Token }}' : escapeHtmlText(code);
  const headline = escapeHtmlText(
    options?.headline || 'Your 6-Digit LetChat Verification Code'
  );
  const description = escapeHtmlText(
    options?.description ||
      'Enter this 6-digit verification code in LetChat to verify your email and open your Chats.'
  );
  const badgeText = escapeHtmlText(options?.badgeText || 'LetChat FLOW');
  const footerNote = escapeHtmlText(
    options?.footerNote ||
      'This 6-digit code expires shortly. If you did not request it, you can safely ignore this email.'
  );

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${headline}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#06090F;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#FFFFFF;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#06090F;padding:36px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;background:linear-gradient(180deg,#121A24 0%,#0B1017 100%);background-color:#0E151D;border:1px solid rgba(16,185,129,0.38);border-radius:24px;overflow:hidden;box-shadow:0 20px 44px rgba(0,0,0,0.55);">
            <tr>
              <td style="height:3px;background:linear-gradient(90deg,#059669,#34D399,#10B981);font-size:0;line-height:0;">&nbsp;</td>
            </tr>
            <tr>
              <td align="center" style="padding:36px 32px 18px 32px;">
                <div style="display:inline-block;padding:8px 16px;border-radius:999px;background-color:rgba(16,185,129,0.14);border:1px solid rgba(52,211,153,0.42);color:#34D399;font-size:12px;font-weight:800;letter-spacing:1.6px;text-transform:uppercase;">
                  ${badgeText}
                </div>
                <h1 style="margin:20px 0 10px 0;font-size:24px;line-height:1.3;font-weight:800;color:#FFFFFF;letter-spacing:-0.3px;">
                  ${headline}
                </h1>
                <p style="margin:0;font-size:15px;line-height:1.6;color:#CBD5E1;">
                  ${description}
                </p>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:14px 32px 26px 32px;">
                <div style="display:inline-block;padding:20px 34px;border-radius:20px;background:linear-gradient(135deg,rgba(16,185,129,0.18) 0%,rgba(5,150,105,0.28) 100%);border:2px solid rgba(52,211,153,0.6);box-shadow:0 12px 28px rgba(16,185,129,0.24);">
                  <span style="font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:36px;line-height:1.1;font-weight:900;letter-spacing:10px;color:#34D399;">
                    ${safeCode}
                  </span>
                </div>
              </td>
            </tr>
            <tr>
              <td style="padding:0 32px 26px 32px;">
                <div style="padding:14px 16px;border-radius:14px;background-color:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.09);font-size:13px;line-height:1.5;color:#94A3B8;text-align:center;">
                  Return to the LetChat app and type this <strong style="color:#FFFFFF;">6-digit code</strong> to go straight to your Chats. No links needed.
                </div>
              </td>
            </tr>
            <tr>
              <td align="center" style="padding:16px 32px 28px 32px;border-top:1px solid rgba(255,255,255,0.08);font-size:12px;line-height:1.5;color:#64748B;">
                LetChat FLOW · 18+ Private Messaging<br />
                ${footerNote}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/**
 * Backward-compatible alias that builds the 6-digit verification code template.
 */
export function buildConfirmAccountEmailHtml(codeOrToken = '{{ .Token }}'): string {
  return buildVerificationCodeEmailHtml(codeOrToken);
}
