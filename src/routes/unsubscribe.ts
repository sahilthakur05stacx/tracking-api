import { Router, Request, Response } from 'express';
import { supabase } from '../lib/supabase';

const router = Router();

// GET /t/u/:token - Show unsubscribe confirmation page
router.get('/:token', async (req: Request, res: Response) => {
  try {
    const { token } = req.params;

    // Get unsubscribe token info
    const { data: tokenData, error } = await supabase
      .from('unsubscribe_tokens')
      .select('id, contact_id, organization_id, campaign_id, used_at')
      .eq('token', token)
      .single();

    if (error || !tokenData) {
      res.status(404).send(renderPage('Invalid Link', 'This unsubscribe link is invalid or has expired.'));
      return;
    }

    if (tokenData.used_at) {
      res.send(renderPage('Already Unsubscribed', 'You have already been unsubscribed from this mailing list.'));
      return;
    }

    // Get contact info
    const { data: contact } = await supabase
      .from('contacts')
      .select('email, full_name')
      .eq('id', tokenData.contact_id)
      .single();

    const email = contact?.email || 'your email';

    res.send(renderPage(
      'Unsubscribe',
      `
        <p>You are about to unsubscribe <strong>${email}</strong> from our mailing list.</p>
        <form method="POST" action="/unsubscribe/${token}">
          <button type="submit" style="background-color: #dc2626; color: white; padding: 12px 24px; border: none; border-radius: 6px; font-size: 16px; cursor: pointer;">
            Confirm Unsubscribe
          </button>
        </form>
        <p style="margin-top: 20px; color: #666; font-size: 14px;">
          Changed your mind? Simply close this page.
        </p>
      `
    ));
  } catch (error) {
    console.error('Error showing unsubscribe page:', error);
    res.status(500).send(renderPage('Error', 'An error occurred. Please try again later.'));
  }
});

// POST /t/u/:token - Process unsubscribe
router.post('/:token', async (req: Request, res: Response) => {
  try {
    const { token } = req.params;

    // Get unsubscribe token info
    const { data: tokenData, error } = await supabase
      .from('unsubscribe_tokens')
      .select('id, contact_id, organization_id, campaign_id, tracking_id, email_log_id, used_at')
      .eq('token', token)
      .single();

    if (error || !tokenData) {
      res.status(404).send(renderPage('Invalid Link', 'This unsubscribe link is invalid or has expired.'));
      return;
    }

    if (tokenData.used_at) {
      res.send(renderPage('Already Unsubscribed', 'You have already been unsubscribed from this mailing list.'));
      return;
    }

    // Get contact email
    const { data: contact } = await supabase
      .from('contacts')
      .select('email')
      .eq('id', tokenData.contact_id)
      .single();

    // Mark token as used
    await supabase
      .from('unsubscribe_tokens')
      .update({ used_at: new Date().toISOString() })
      .eq('id', tokenData.id);

    // Update contact status to unsubscribed
    await supabase
      .from('contacts')
      .update({ status: 'unsubscribed' })
      .eq('id', tokenData.contact_id);

    // Record unsubscribe
    await supabase.from('unsubscribes').insert({
      organization_id: tokenData.organization_id,
      email: contact?.email,
      reason: 'link_click',
      source: {
        campaignId: tokenData.campaign_id,
        emailLogId: tokenData.email_log_id,
      },
    });

    res.send(renderPage(
      'Unsubscribed',
      `
        <p style="color: #16a34a; font-size: 24px;">✓</p>
        <p>You have been successfully unsubscribed from our mailing list.</p>
        <p style="margin-top: 20px; color: #666; font-size: 14px;">
          You will no longer receive emails from this sender.
        </p>
      `
    ));
  } catch (error) {
    console.error('Error processing unsubscribe:', error);
    res.status(500).send(renderPage('Error', 'An error occurred. Please try again later.'));
  }
});

// RFC 8058 List-Unsubscribe-Post handler (one-click unsubscribe)
router.post('/:token/one-click', async (req: Request, res: Response) => {
  try {
    const { token } = req.params;
    const listUnsubscribe = req.body?.['List-Unsubscribe'];

    // Validate one-click request
    if (listUnsubscribe !== 'One-Click') {
      res.status(400).send('Invalid one-click unsubscribe request');
      return;
    }

    // Get and process unsubscribe token
    const { data: tokenData, error } = await supabase
      .from('unsubscribe_tokens')
      .select('id, contact_id, organization_id, campaign_id, tracking_id, email_log_id, used_at')
      .eq('token', token)
      .single();

    if (error || !tokenData || tokenData.used_at) {
      res.status(200).send('OK'); // Return 200 even if already unsubscribed
      return;
    }

    // Get contact email
    const { data: contact } = await supabase
      .from('contacts')
      .select('email')
      .eq('id', tokenData.contact_id)
      .single();

    // Mark token as used
    await supabase
      .from('unsubscribe_tokens')
      .update({ used_at: new Date().toISOString() })
      .eq('id', tokenData.id);

    // Update contact status
    await supabase
      .from('contacts')
      .update({ status: 'unsubscribed' })
      .eq('id', tokenData.contact_id);

    // Record unsubscribe
    await supabase.from('unsubscribes').insert({
      organization_id: tokenData.organization_id,
      email: contact?.email,
      reason: 'link_click',
      source: {
        campaignId: tokenData.campaign_id,
        emailLogId: tokenData.email_log_id,
      },
    });

    res.status(200).send('OK');
  } catch (error) {
    console.error('Error processing one-click unsubscribe:', error);
    res.status(200).send('OK'); // Return 200 to avoid retries
  }
});

function renderPage(title: string, content: string): string {
  return `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
      margin: 0;
      background-color: #f9fafb;
    }
    .container {
      text-align: center;
      padding: 40px;
      background: white;
      border-radius: 12px;
      box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
      max-width: 400px;
    }
    h1 {
      color: #111827;
      margin-bottom: 20px;
    }
  </style>
</head>
<body>
  <div class="container">
    <h1>${title}</h1>
    ${content}
  </div>
</body>
</html>
  `.trim();
}

export default router;
