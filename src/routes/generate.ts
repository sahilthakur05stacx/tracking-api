import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { supabase } from '../lib/supabase';
import { requireApiKey } from '../lib/auth';

const router = Router();

const API_URL = process.env.API_URL || 'http://localhost:3000';

interface GenerateTrackingRequest {
  email_log_id: string;
  organization_id: string;
  contact_id: string;
  campaign_id?: string;
  recipient_id?: string;
  html_body?: string;
  sender_address?: string;
  links?: Array<{
    link_id: string;
    original_url: string;
  }>;
}

// Extract links from HTML
function extractLinksFromHtml(html: string): Array<{ link_id: string; original_url: string }> {
  const links: Array<{ link_id: string; original_url: string }> = [];
  // Match <a href="..."> but exclude mailto:, tel:, #anchors, and {{...}} placeholders
  const linkRegex = /<a\s+[^>]*href=["']([^"']+)["'][^>]*>/gi;
  let match;
  let linkIndex = 0;

  while ((match = linkRegex.exec(html)) !== null) {
    const url = match[1];
    // Skip mailto, tel, anchors, and template variables
    if (
      !url.startsWith('mailto:') &&
      !url.startsWith('tel:') &&
      !url.startsWith('#') &&
      !url.startsWith('{{')
    ) {
      links.push({
        link_id: `l${linkIndex++}`,
        original_url: url,
      });
    }
  }

  return links;
}

// Rewrite links in HTML with tracking URLs
function rewriteLinksInHtml(
  html: string,
  trackedLinks: Array<{ link_id: string; original_url: string; tracking_url: string }>
): string {
  let result = html;

  for (const link of trackedLinks) {
    // Escape special regex characters in URL
    const escapedUrl = link.original_url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`href=["']${escapedUrl}["']`, 'g');
    result = result.replace(regex, `href="${link.tracking_url}"`);
  }

  return result;
}

// Inject tracking pixel before </body>
function injectTrackingPixel(html: string, pixelHtml: string): string {
  // Try to inject before </body>
  if (html.includes('</body>')) {
    return html.replace('</body>', `${pixelHtml}</body>`);
  }
  // If no </body>, append at the end
  return html + pixelHtml;
}

// POST /api/generate - Generate tracking URLs for an email
router.post('/', requireApiKey, async (req: Request, res: Response) => {
  try {
    const {
      email_log_id,
      organization_id,
      contact_id,
      campaign_id,
      recipient_id,
      html_body,
      sender_address,
      links: providedLinks,
    } = req.body as GenerateTrackingRequest;

    if (!email_log_id || !organization_id || !contact_id) {
      res.status(400).json({ error: 'email_log_id, organization_id, and contact_id are required' });
      return;
    }

    // Get or create tracking_id for this email_log
    const { data: emailLog, error: fetchError } = await supabase
      .from('email_logs')
      .select('tracking_id')
      .eq('id', email_log_id)
      .single();

    if (fetchError) {
      console.error('Supabase fetch error:', fetchError);
      res.status(404).json({ error: 'Email log not found', details: fetchError.message });
      return;
    }

    const tracking_id = emailLog.tracking_id || crypto.randomUUID();

    // Update email_log with tracking_id if it didn't have one
    if (!emailLog.tracking_id) {
      await supabase
        .from('email_logs')
        .update({ tracking_id })
        .eq('id', email_log_id);
    }

    // Generate open tracking pixel URL and HTML
    const open_pixel_url = `${API_URL}/track/open/${tracking_id}.gif`;
    const pixel_html = `<img src="${open_pixel_url}" width="1" height="1" alt="" style="display:none;border:0;" />`;

    // Generate unsubscribe URL (token-based)
    const unsubscribe_token = crypto.randomUUID();
    const unsubscribe_url = `${API_URL}/unsubscribe/${unsubscribe_token}`;

    // Save unsubscribe token to database
    const { error: unsubError } = await supabase.from('unsubscribe_tokens').insert({
      organization_id,
      contact_id,
      campaign_id: campaign_id || null,
      email_log_id,
      tracking_id,
      token: unsubscribe_token,
    });

    if (unsubError) {
      console.error('Error inserting unsubscribe token:', unsubError);
    }

    // Extract links from HTML if not provided
    const linksToTrack = providedLinks || (html_body ? extractLinksFromHtml(html_body) : []);

    // Generate click tracking URLs for each link
    const tracked_links: Array<{
      link_id: string;
      original_url: string;
      tracking_url: string;
    }> = [];

    for (const link of linksToTrack) {
      const tracking_url = `${API_URL}/track/click/${tracking_id}/${link.link_id}`;

      // Store tracked link in database
      const { error: linkError } = await supabase.from('tracked_links').insert({
        organization_id,
        email_log_id,
        tracking_id,
        link_id: link.link_id,
        original_url: link.original_url,
        tracking_url,
      });

      if (linkError) {
        console.error('Error inserting tracked link:', linkError);
      }

      tracked_links.push({
        link_id: link.link_id,
        original_url: link.original_url,
        tracking_url,
      });
    }

    // Process HTML body if provided
    let tracked_body = html_body || '';

    if (html_body) {
      // 1. Rewrite links to tracking URLs
      tracked_body = rewriteLinksInHtml(tracked_body, tracked_links);

      // 2. Replace {{unsubscribe_url}} with generated URL
      tracked_body = tracked_body.replace(/\{\{unsubscribe_url\}\}/g, unsubscribe_url);

      // 3. Replace {{physical_address}} with sender address
      if (sender_address) {
        tracked_body = tracked_body.replace(/\{\{physical_address\}\}/g, sender_address);
      }

      // 4. Inject tracking pixel before </body>
      tracked_body = injectTrackingPixel(tracked_body, pixel_html);
    }

    // List-Unsubscribe headers for email clients (Gmail, Apple Mail)
    const list_unsubscribe_header = `<${unsubscribe_url}>`;
    const list_unsubscribe_post_header = 'List-Unsubscribe=One-Click';

    res.json({
      tracking_id,
      pixel_html,
      open_pixel_url,
      tracked_body,
      unsubscribe_url,
      unsubscribe_token,
      tracked_links,
      list_unsubscribe_header,
      list_unsubscribe_post_header,
    });
  } catch (error) {
    console.error('Error generating tracking URLs:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
