import { Router, Request, Response } from 'express';
import { supabase } from '../lib/supabase';
import { TRACKING_PIXEL, PIXEL_HEADERS } from '../lib/pixel';
import { getClientInfo, getDeviceType } from '../lib/geo';

const router = Router();

// Detect bot/proxy opens (Gmail, Yahoo, Outlook, etc.)
function isBotOpen(userAgent: string | null): boolean {
  if (!userAgent) return false;
  const ua = userAgent.toLowerCase();
  const botPatterns = [
    'googleimageproxy',
    'ggpht.com',
    'yahoomailproxy',
    'yahoo! slurp',
    'bingpreview',
    'outlook-ios',
    'outlook-android',
    'microsoft office',
    'ms office',
    'bot',
    'crawler',
    'spider',
    'slurp',
    'fetch',
    'prerender',
    'headless',
  ];
  return botPatterns.some(pattern => ua.includes(pattern));
}

// GET /t/o/:tracking_id.gif - Track email open
router.get('/:tracking_id.gif', async (req: Request, res: Response) => {
  try {
    const tracking_id = req.params.tracking_id;

    if (!tracking_id) {
      // Return pixel anyway to not break email display
      res.set(PIXEL_HEADERS).send(TRACKING_PIXEL);
      return;
    }

    // Get client info
    const { userAgent, geo } = getClientInfo(req);

    // Get email_log with related data
    const { data: emailLog } = await supabase
      .from('email_logs')
      .select('id, organization_id, campaign_id, contact_id, recipient_id, subject')
      .eq('tracking_id', tracking_id)
      .single();

    if (emailLog) {
      // Fetch contact and campaign details for denormalized fields
      let contactEmail: string | null = null;
      let contactName: string | null = null;
      let campaignName: string | null = null;
      let senderEmail: string | null = null;
      let senderName: string | null = null;

      if (emailLog.contact_id) {
        const { data: contact } = await supabase
          .from('contacts')
          .select('email, full_name')
          .eq('id', emailLog.contact_id)
          .single();
        if (contact) {
          contactEmail = contact.email;
          contactName = contact.full_name;
        }
      }

      if (emailLog.campaign_id) {
        const { data: campaign } = await supabase
          .from('campaigns')
          .select('name, sender')
          .eq('id', emailLog.campaign_id)
          .single();
        if (campaign) {
          campaignName = campaign.name;
          const sender = campaign.sender as { name?: string; email?: string } | null;
          senderEmail = sender?.email || null;
          senderName = sender?.name || null;
        }
      }

      const isBot = isBotOpen(userAgent);

      // Only increment open count for real human opens
      if (!isBot) {
        await supabase.rpc('increment_open_count', { p_tracking_id: tracking_id });
      }
      await supabase.from('email_events').insert({
        organization_id: emailLog.organization_id,
        email_log_id: emailLog.id,
        campaign_id: emailLog.campaign_id,
        contact_id: emailLog.contact_id,
        tracking_id,
        contact_email: contactEmail,
        contact_name: contactName,
        campaign_name: campaignName,
        sender_email: senderEmail,
        sender_name: senderName,
        user_agent: userAgent,
        ip_address: geo.ip_address,
        ip_country: geo.ip_country || null,
        ip_city: geo.ip_city || null,
        event_type: 'email_opened',
        event_data: {
          tracking_id,
          user_agent: userAgent,
          ip_address: geo.ip_address,
          device_type: getDeviceType(userAgent),
          is_bot: isBot,
        },
      });
    }

    // Always return the pixel
    res.set(PIXEL_HEADERS).send(TRACKING_PIXEL);
  } catch (error) {
    console.error('Error tracking open:', error);
    // Return pixel anyway to not break email display
    res.set(PIXEL_HEADERS).send(TRACKING_PIXEL);
  }
});

export default router;
